from __future__ import annotations

import threading
import time
import unittest
from unittest.mock import patch

import numpy as np

from agents.evidence_assembly import (
    NEUTRAL_INTENT,
    OTHER_INTENT,
    PRIMARY_INTENT,
    EvidenceAssemblyAgent,
)
from agents.query_analysis import QueryAnalysisAgent
from agents.rag import RAGAgent
from agents.semantic_scholar import SemanticScholarAgent
from reference_utils import GENE_IDENTITY_POLICY_VERSION


class FakeLLM:
    def __init__(self, response: str):
        self.response = response

    def chat(self, _messages):
        return self.response


class FakeReranker:
    def predict(self, _pairs, **_kwargs):
        return np.asarray([0.1, 0.9], dtype=np.float32)


class FakePolicyRAG:
    def rerank(self, _query, candidates, enabled=None):
        out = []
        for text, meta in candidates:
            enriched = dict(meta)
            enriched["reranker_score"] = enriched.pop("test_score")
            out.append((text, enriched))
        return sorted(out, key=lambda item: item[1]["reranker_score"], reverse=True)


class FakeIndexRAG:
    def __init__(self, documents=None):
        self.documents = list(documents or [])

    @staticmethod
    def _matches(metadata, where):
        clauses = where.get("$and", [where])
        return all(
            all(metadata.get(key) == value for key, value in clause.items())
            for clause in clauses
        )

    def has_documents(self, where):
        return any(self._matches(doc["meta"], where) for doc in self.documents)

    def upsert_docs(self, documents):
        self.documents.extend(documents)


class FakeIndexS2:
    def __init__(self, cached=None):
        self.cached = set(cached or [])
        self.calls = []

    def cached_query_succeeded(self, gene, phenotype=None):
        return (gene, phenotype) in self.cached

    def cached_papers(self, gene, phenotype=None):
        if (gene, phenotype) not in self.cached:
            return []
        return [{"paperId": f"{gene}-{phenotype or 'general'}"}]

    def cached_for_gene(self, gene, limit, phenotype=None, progress_callback=None):
        self.calls.append((gene, phenotype, limit))
        self.cached.add((gene, phenotype))
        return [{"paperId": f"{gene}-{phenotype or 'general'}"}]

    def papers_to_docs(self, gene, papers, pool_type, phenotype=None):
        if not papers:
            return []
        return [{
            "id": papers[0]["paperId"],
            "text": f"{gene} evidence",
            "meta": {
                "gene": gene,
                "pool_type": pool_type,
                "phenotype": phenotype,
            },
        }]

    def pagination_status(self, gene, phenotype=None, **_kwargs):
        return {
            "fetch_ok": (gene, phenotype) in self.cached,
            "pagination_complete": False,
            "enrichment_complete": False,
        }


class FakeTerminalEmptyS2:
    def __init__(self):
        self.recorded = None

    def cached_query_succeeded(self, _gene, _phenotype=None):
        return True

    def cached_papers(self, _gene, _phenotype=None):
        return [{"paperId": "irrelevant"}]

    def cached_for_gene(self, _gene, limit, phenotype=None, progress_callback=None):
        return [{"paperId": "irrelevant"}]

    def papers_to_docs(self, _gene, _papers, pool_type, phenotype=None):
        return []

    def pagination_status(self, _gene, _phenotype=None, **_kwargs):
        return {
            "fetch_ok": True,
            "pagination_complete": True,
            "enrichment_complete": False,
            "zero_yield_pages": 0,
        }

    def record_enrichment_status(self, _gene, _phenotype=None, **kwargs):
        self.recorded = kwargs


class FakeRateLimitedS2:
    def __init__(self):
        self.calls = []

    def cached_query_succeeded(self, _gene, _phenotype=None):
        return False

    def cached_for_gene(self, gene, limit, phenotype=None, progress_callback=None):
        self.calls.append((gene, phenotype, limit))
        return []

    def papers_to_docs(self, _gene, _papers, pool_type, phenotype=None):
        return []

    def get_health_status(self):
        return {
            "last_status_code": 429,
            "last_retry_after_seconds": None,
        }


class FakeEnrichmentQueue:
    def __init__(self, scheduled=True):
        self.scheduled = scheduled
        self.calls = []

    def schedule(self, **kwargs):
        self.calls.append(kwargs)
        return self.scheduled


class FakeProbeS2:
    def probe_api_key(self):
        return {"status": "ok", "http_status": 200}


class FakeIndexOT:
    def doc_for_gene(self, _gene):
        return None


def candidate(
    *,
    paper_id: str,
    title: str,
    abstract: str,
    score: float,
    phenotype: str,
) -> tuple[str, dict]:
    text = f"{title}\n\n{abstract}"
    return text, {
        "source": "semanticscholar",
        "gene": "GENE1",
        "pool_type": "phenotype" if phenotype else "general",
        "phenotype": phenotype,
        "paperId": paper_id,
        "title": title,
        "citationCount": 5,
        "extracted_genes": "GENE1",
        "extracted_phenotypes": phenotype,
        "gene_identity_validated": True,
        "gene_identity_policy_version": GENE_IDENTITY_POLICY_VERSION,
        "test_score": score,
    }


class DiseaseIntentTests(unittest.TestCase):
    def analyze(self, question: str, response: str) -> dict:
        return QueryAnalysisAgent(FakeLLM(response)).analyze(
            question,
            available_genes=["GENE1"],
        )

    def test_llm_failure_falls_back_to_deterministic_analysis(self):
        # An overloaded provider must not turn every follow-up into HTTP 500.
        class FailingLLM:
            def chat(self, _messages):
                raise RuntimeError("completion response contained no choices (code=502)")

        with self.assertLogs("agents.query_analysis", level="WARNING"):
            result = QueryAnalysisAgent(FailingLLM()).analyze(
                "Does GENE1 affect breast cancer risk?",
                available_genes=["GENE1"],
            )

        self.assertEqual(result["genes"], ["GENE1"])
        self.assertIn("breast cancer", result["phenotypes"])
        self.assertEqual(result["scope"], "general")
        self.assertIn("Does GENE1 affect breast cancer risk?", result["rewritten_query"])

    def test_neutral_gene_question_does_not_default_to_breast_cancer(self):
        result = self.analyze(
            "What does GENE1 do?",
            '{"rewritten_query":"GENE1 biological function","genes":["GENE1"],'
            '"phenotypes":[],"scope":"named_genes","disease_intent":"disease_neutral"}',
        )
        self.assertEqual(result["disease_intent"], NEUTRAL_INTENT)
        self.assertEqual(result["phenotypes"], [])

    def test_explicit_korean_other_disease_is_canonicalized(self):
        result = self.analyze(
            "GENE1은 갑상선암과 관련이 있나요?",
            '{"rewritten_query":"GENE1 thyroid cancer association","genes":["GENE1"],'
            '"phenotypes":["thyroid cancer"],"scope":"named_genes",'
            '"disease_intent":"other_disease"}',
        )
        self.assertEqual(result["disease_intent"], OTHER_INTENT)
        self.assertEqual(result["phenotypes"], ["thyroid cancer"])

    def test_broad_other_disease_query_does_not_infer_primary(self):
        result = self.analyze(
            "What other diseases are associated with GENE1?",
            '{"rewritten_query":"GENE1 associations with other diseases",'
            '"genes":["GENE1"],"phenotypes":[],"scope":"named_genes",'
            '"disease_intent":"other_disease"}',
        )
        self.assertEqual(result["disease_intent"], OTHER_INTENT)
        self.assertNotIn("breast cancer", result["phenotypes"])

    def test_named_disease_outside_alias_catalog_is_retained(self):
        result = self.analyze(
            "Is GENE1 associated with Behcet disease?",
            '{"rewritten_query":"GENE1 Behcet disease association",'
            '"genes":["GENE1"],"phenotypes":["Behcet disease"],'
            '"scope":"named_genes","disease_intent":"other_disease"}',
        )
        self.assertEqual(result["disease_intent"], OTHER_INTENT)
        self.assertEqual(result["phenotypes"], ["behcet disease"])


class PolicyRankingTests(unittest.TestCase):
    def setUp(self):
        self.agent = EvidenceAssemblyAgent(FakePolicyRAG(), None, None)

    def rank(self, rows, intent, targets):
        return self.agent._rank_candidates(
            gene="GENE1",
            query="GENE1 evidence",
            candidates=rows,
            intent=intent,
            targets=targets,
            broad_other=False,
            broad_cancers_only=False,
            top_k=10,
        )

    def test_broad_other_diseases_treats_non_cancer_disease_as_direct(self):
        match = self.agent._disease_match(
            ["rheumatoid arthritis"],
            intent=OTHER_INTENT,
            targets=[],
            broad_other=True,
            broad_cancers_only=False,
        )
        self.assertEqual(match, "direct")

    def test_broad_other_cancers_does_not_treat_non_cancer_as_direct(self):
        match = self.agent._disease_match(
            ["rheumatoid arthritis"],
            intent=OTHER_INTENT,
            targets=[],
            broad_other=True,
            broad_cancers_only=True,
        )
        self.assertEqual(match, "related")

    def test_primary_boost_is_soft_not_a_hard_quota(self):
        breast = candidate(
            paper_id="breast",
            title="GENE1 in breast cancer",
            abstract="GENE1 breast cancer evidence.",
            score=0.60,
            phenotype="breast cancer",
        )
        strong_other = candidate(
            paper_id="thyroid",
            title="GENE1 in thyroid cancer",
            abstract="GENE1 thyroid cancer evidence.",
            score=0.90,
            phenotype="thyroid cancer",
        )
        _, refs, _ = self.rank([breast, strong_other], PRIMARY_INTENT, ["breast cancer"])
        self.assertEqual(refs[0]["paperId"], "thyroid")
        self.assertEqual(refs[1]["disease_match"], "direct")

    def test_direct_primary_evidence_wins_when_relevance_is_close(self):
        breast = candidate(
            paper_id="breast",
            title="GENE1 in breast cancer",
            abstract="GENE1 breast cancer evidence.",
            score=0.80,
            phenotype="breast cancer",
        )
        other = candidate(
            paper_id="thyroid",
            title="GENE1 in thyroid cancer",
            abstract="GENE1 thyroid cancer evidence.",
            score=0.90,
            phenotype="thyroid cancer",
        )
        _, refs, _ = self.rank([breast, other], PRIMARY_INTENT, ["breast cancer"])
        self.assertEqual(refs[0]["paperId"], "breast")

    def test_explicit_other_disease_overrides_primary_preference(self):
        thyroid = candidate(
            paper_id="thyroid",
            title="GENE1 in thyroid cancer",
            abstract="GENE1 thyroid cancer evidence.",
            score=0.80,
            phenotype="thyroid cancer",
        )
        breast = candidate(
            paper_id="breast",
            title="GENE1 in breast cancer",
            abstract="GENE1 breast cancer evidence.",
            score=0.90,
            phenotype="breast cancer",
        )
        _, refs, _ = self.rank([thyroid, breast], OTHER_INTENT, ["thyroid cancer"])
        self.assertEqual(refs[0]["paperId"], "thyroid")
        self.assertEqual(refs[0]["disease_match"], "direct")


class EvidenceIndexProgressTests(unittest.TestCase):
    @staticmethod
    def document(gene, pool_type, phenotype=None):
        return {
            "id": f"{gene}-{pool_type}-{phenotype or 'general'}",
            "text": f"{gene} evidence",
            "meta": {
                "gene": gene,
                "pool_type": pool_type,
                "phenotype": phenotype,
            },
        }

    def test_reports_when_both_query_pools_are_already_in_vector_store(self):
        rag = FakeIndexRAG([
            self.document("GENE1", "general"),
            self.document("GENE1", "phenotype", "breast cancer"),
        ])
        s2 = FakeIndexS2()
        agent = EvidenceAssemblyAgent(rag, FakeIndexOT(), s2)
        progress = []

        agent._ensure_indexed_for_gene("GENE1", progress_callback=progress.append)

        self.assertEqual(s2.calls, [])
        self.assertTrue(any("Vector store reuse" in message for message in progress))
        self.assertTrue(any("indexed general and breast cancer query pools" in message for message in progress))
        self.assertTrue(any("no upstream literature request" in message for message in progress))

    def test_distinguishes_cached_rebuild_from_required_api_query(self):
        general = self.document("GENE1", "general")
        cached_s2 = FakeIndexS2(cached={("GENE1", "breast cancer")})
        cached_agent = EvidenceAssemblyAgent(
            FakeIndexRAG([general]), FakeIndexOT(), cached_s2
        )
        cached_progress = []
        cached_agent._ensure_indexed_for_gene(
            "GENE1", progress_callback=cached_progress.append
        )
        self.assertTrue(any("successful local Semantic Scholar cache exists" in message for message in cached_progress))
        self.assertTrue(any("without a new upstream request" in message for message in cached_progress))

        live_s2 = FakeIndexS2()
        live_agent = EvidenceAssemblyAgent(
            FakeIndexRAG([general]), FakeIndexOT(), live_s2
        )
        live_progress = []
        live_agent._ensure_indexed_for_gene(
            "GENE1", progress_callback=live_progress.append
        )
        self.assertTrue(any("automatic disease-pool augmentation is disabled" in message for message in live_progress))
        self.assertEqual(live_s2.calls, [])

    def test_interactive_miss_queues_s2_without_calling_it(self):
        s2 = FakeRateLimitedS2()
        queue = FakeEnrichmentQueue()
        agent = EvidenceAssemblyAgent(
            FakeIndexRAG(), FakeIndexOT(), s2, enrichment_queue=queue
        )
        progress = []

        agent._ensure_indexed_for_gene("GENE1", progress_callback=progress.append)
        agent._ensure_indexed_for_gene("GENE2", progress_callback=progress.append)

        self.assertEqual(s2.calls, [])
        self.assertEqual([call["gene"] for call in queue.calls], ["GENE1", "GENE2"])
        self.assertTrue(any("queued in the background" in message for message in progress))

    def test_interactive_batch_does_not_wait_for_semantic_scholar_cooldown(self):
        agent = EvidenceAssemblyAgent(FakeIndexRAG(), FakeIndexOT(), FakeIndexS2())
        agent._s2_cooldown_until = time.monotonic() + 1
        progress = []

        with patch("agents.evidence_assembly.time.sleep") as sleep:
            with agent.interactive_request_batch(progress.append):
                pass

        sleep.assert_not_called()
        self.assertFalse(any(
            "Waiting before retrieving literature" in message
            for message in progress
        ))

    def test_repeated_rate_limits_double_the_runtime_cooldown(self):
        s2 = FakeRateLimitedS2()
        agent = EvidenceAssemblyAgent(FakeIndexRAG(), FakeIndexOT(), s2)

        agent._fetch_semantic_scholar_pool(
            "GENE1", pool_type="general", phenotype=None, limit=10,
            progress_callback=None,
        )
        first_remaining = agent._s2_cooldown_until - time.monotonic()
        agent._s2_cooldown_until = 0.0
        agent._fetch_semantic_scholar_pool(
            "GENE2", pool_type="general", phenotype=None, limit=10,
            progress_callback=None,
        )
        second_remaining = agent._s2_cooldown_until - time.monotonic()

        self.assertEqual(agent._s2_rate_limit_streak, 2)
        self.assertGreater(first_remaining, 29)
        self.assertGreater(second_remaining, 59)
        status = agent.get_runtime_status()
        self.assertEqual(status["scope"], "semantic_scholar_fallback")
        self.assertEqual(status["last_query"], "GENE2")
        self.assertIsNotNone(status["cooldown_expires_at"])
        self.assertNotIn("phenotype", status)

    def test_successful_live_request_resets_rate_limit_streak(self):
        agent = EvidenceAssemblyAgent(
            FakeIndexRAG(), FakeIndexOT(), FakeIndexS2()
        )
        agent._s2_rate_limit_streak = 3

        agent._fetch_semantic_scholar_pool(
            "GENE1", pool_type="general", phenotype=None, limit=10,
            progress_callback=None,
        )

        self.assertEqual(agent._s2_rate_limit_streak, 0)
        self.assertEqual(agent._s2_cooldown_until, 0.0)

    def test_key_check_does_not_clear_gene_search_cooldown(self):
        agent = EvidenceAssemblyAgent(
            FakeIndexRAG(), FakeIndexOT(), FakeProbeS2()
        )
        agent._s2_rate_limit_streak = 2
        agent._s2_cooldown_until = time.monotonic() + 60

        result = agent.manually_probe_semantic_scholar()

        self.assertEqual(result["status"], "ok")
        self.assertEqual(agent._s2_rate_limit_streak, 2)
        self.assertGreater(agent._s2_cooldown_until, time.monotonic())

    def test_rate_limited_key_check_does_not_open_retrieval_cooldown(self):
        class RateLimitedProbeS2:
            def probe_api_key(self):
                return {"status": "rate_limited", "http_status": 429}

        agent = EvidenceAssemblyAgent(
            FakeIndexRAG(), FakeIndexOT(), RateLimitedProbeS2()
        )

        result = agent.manually_probe_semantic_scholar()

        self.assertEqual(result["status"], "rate_limited")
        self.assertEqual(agent._s2_rate_limit_streak, 0)
        self.assertEqual(agent._s2_cooldown_until, 0.0)

    def test_manual_pool_query_uses_the_shared_indexing_path(self):
        rag = FakeIndexRAG()
        s2 = FakeIndexS2()
        agent = EvidenceAssemblyAgent(rag, FakeIndexOT(), s2)

        result = agent.manually_index_pool("GENE1", phenotype="thyroid cancer")

        self.assertTrue(result["ok"])
        self.assertEqual(result["status"], "indexed")
        self.assertEqual(s2.calls, [("GENE1", "thyroid cancer", 10)])
        self.assertTrue(rag.has_documents({
            "$and": [
                {"gene": "GENE1"},
                {"pool_type": "phenotype"},
                {"phenotype": "thyroid cancer"},
            ]
        }))

    def test_manual_pool_query_fetches_missing_cache_for_an_indexed_pool(self):
        rag = FakeIndexRAG([self.document("GENE1", "general")])
        s2 = FakeIndexS2()
        agent = EvidenceAssemblyAgent(rag, FakeIndexOT(), s2)

        result = agent.manually_index_pool("GENE1")

        self.assertEqual(result["status"], "already_indexed")
        self.assertEqual(s2.calls, [("GENE1", None, 10)])

    def test_manual_pool_query_can_continue_an_unfinished_indexed_pool(self):
        rag = FakeIndexRAG([self.document("GENE1", "general")])
        s2 = FakeIndexS2(cached={("GENE1", None)})
        queue = FakeEnrichmentQueue()
        agent = EvidenceAssemblyAgent(
            rag,
            FakeIndexOT(),
            s2,
            enrichment_queue=queue,
        )

        result = agent.manually_index_pool("GENE1")

        self.assertEqual(result["status"], "enrichment_queued")
        self.assertTrue(result["scheduled"])
        self.assertTrue(result["documents_present"])
        self.assertEqual(s2.calls, [])
        self.assertEqual(queue.calls[0]["gene"], "GENE1")
        self.assertEqual(queue.calls[0]["pool_type"], "general")

    def test_manual_pool_query_does_not_continue_a_finished_indexed_pool(self):
        rag = FakeIndexRAG([self.document("GENE1", "general")])
        s2 = FakeTerminalEmptyS2()
        queue = FakeEnrichmentQueue()
        agent = EvidenceAssemblyAgent(
            rag,
            FakeIndexOT(),
            s2,
            enrichment_queue=queue,
        )

        result = agent.manually_index_pool("GENE1")

        self.assertEqual(result["status"], "already_complete")
        self.assertFalse(result["scheduled"])
        self.assertEqual(queue.calls, [])

    def test_manual_pool_query_persists_terminal_empty_cache_state(self):
        s2 = FakeTerminalEmptyS2()
        agent = EvidenceAssemblyAgent(FakeIndexRAG(), FakeIndexOT(), s2)

        result = agent.manually_index_pool("TSBP1-AS1")

        self.assertTrue(result["ok"])
        self.assertEqual(result["status"], "no_eligible_documents")
        self.assertEqual(s2.recorded["eligible_count"], 0)
        self.assertTrue(s2.recorded["complete"])
        self.assertEqual(
            s2.recorded["stop_reason"],
            "source_exhausted_or_raw_cap",
        )


class RerankerTests(unittest.TestCase):
    def test_reranker_reorders_dense_candidates_and_preserves_metadata(self):
        rag = RAGAgent.__new__(RAGAgent)
        rag._reranker_enabled = True
        rag._reranker = FakeReranker()
        rag._reranker_error = None
        rag._reranker_lock = threading.Lock()
        rag._reranker_batch_size = 8
        rag._load_reranker = lambda: rag._reranker
        ranked = rag.rerank(
            "query",
            [("first", {"paperId": "a"}), ("second", {"paperId": "b"})],
        )
        self.assertEqual([meta["paperId"] for _, meta in ranked], ["b", "a"])
        self.assertAlmostEqual(ranked[0][1]["reranker_score"], 0.9, places=5)

    def _rag(self, enabled_by_default, model_name="fake-cross-encoder"):
        rag = RAGAgent.__new__(RAGAgent)
        rag._reranker_enabled = enabled_by_default
        rag._reranker_model_name = model_name
        rag._reranker = FakeReranker()
        rag._reranker_error = None
        rag._reranker_lock = threading.Lock()
        rag._reranker_batch_size = 8
        rag._load_reranker = lambda: rag._reranker
        return rag

    def test_request_can_switch_reranker_off_without_changing_default(self):
        rag = self._rag(True)
        candidates = [("first", {"paperId": "a"}), ("second", {"paperId": "b"})]
        ranked = rag.rerank("query", candidates, enabled=False)
        self.assertEqual([meta["paperId"] for _, meta in ranked], ["a", "b"])
        self.assertNotIn("reranker_score", ranked[0][1])
        self.assertTrue(rag._reranker_enabled)

    def test_request_can_switch_reranker_on_when_default_is_off(self):
        rag = self._rag(False)
        candidates = [("first", {"paperId": "a"}), ("second", {"paperId": "b"})]
        ranked = rag.rerank("query", candidates, enabled=True)
        self.assertEqual([meta["paperId"] for _, meta in ranked], ["b", "a"])

    def test_request_cannot_switch_on_an_unconfigured_reranker(self):
        rag = self._rag(False, model_name=None)
        candidates = [("first", {"paperId": "a"}), ("second", {"paperId": "b"})]
        ranked = rag.rerank("query", candidates, enabled=True)
        self.assertEqual([meta["paperId"] for _, meta in ranked], ["a", "b"])


class IngestionHygieneTests(unittest.TestCase):
    def test_correction_and_retraction_notices_are_not_indexed(self):
        agent = SemanticScholarAgent(api_key="")
        papers = [
            {
                "paperId": "correction",
                "title": "Correction: GENE1 in breast cancer",
                "abstract": "GENE1 breast cancer.",
                "citationCount": 2,
            },
            {
                "paperId": "article",
                "title": "GENE1 in breast cancer",
                "abstract": "GENE1 breast cancer.",
                "citationCount": 2,
            },
        ]
        docs = agent.papers_to_docs(
            "GENE1", papers, pool_type="phenotype", phenotype="breast cancer"
        )
        self.assertEqual([doc["meta"]["paperId"] for doc in docs], ["article"])


if __name__ == "__main__":
    unittest.main()
