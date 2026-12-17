"""Questions that combine diseases (phase 2, decided 2026-12-16).

Named diseases only, each with a summary; shared biology only, never a risk
comparison across diseases; the shared-gene list is computed, not generated.
"""
from __future__ import annotations

import json
import unittest
from unittest.mock import patch

import session_logs
from agents.cross_disease import (
    CROSS_DISEASE_RULES,
    side_by_side_text,
    DiseaseContext,
    answer_cross_disease,
    literature_genes,
    shared_report_genes,
)
from routes.chat import run_chat_request
from routes.sessions import session_conversation
from schemas import ChatRequest
import tests.test_individual_conversation as single_disease
from tests.test_individual_conversation import PID, plain_request


def block(top: list[str], bottom: list[str], text: str = "summary") -> dict:
    return {
        "simple_summary": text,
        "model_safe_context": f"safe {text}",
        "detailed_summary": f"detailed {text}",
        "report_payload": {"top_genes": {"selected_genes": top}, "bottom_genes": {"selected_genes": bottom}},
    }


class FakeLLM:
    model = "fake-model"

    def __init__(self, answer: str):
        self.answer = answer
        self.prompts: list[str] = []

    def chat(self, messages, timeout=None):
        self.prompts.append(messages[-1]["content"])
        return json.dumps({"answer": self.answer})


class FakeEvidence:
    """One paper per (gene, disease) call, named after both."""

    def __init__(self, phenotype: str):
        self.phenotype = phenotype
        self.calls: list[dict] = []

    def retrieve_gene_context_for_question(self, gene, question, **kwargs):
        self.calls.append({"gene": gene, **kwargs})
        paper = {"title": f"{gene} in {self.phenotype}", "gene": gene, "paperId": f"PMID:{gene}-{self.phenotype}"}
        return [f"abstract {gene} {self.phenotype}"], [paper], "RAG"


class FakeExplanationAgent:
    FOLLOWUP_TIMEOUT = 60
    conversation_agent = None
    minimize_sensitive_context = True
    rare_findings_provider = None
    trait_profile_provider = None

    def __init__(self, phenotype: str, llm: FakeLLM):
        self.primary_phenotype = phenotype
        self.llm = llm
        self.evidence_agent = FakeEvidence(phenotype)


def contexts(llm: FakeLLM) -> list[DiseaseContext]:
    return [
        DiseaseContext("type2_diabetes", "Type 2 Diabetes", FakeExplanationAgent("type 2 diabetes", llm),
                       block(["TCF7L2", "CDKAL1"], ["LPA"], "t2d")),
        DiseaseContext("coronary_artery_disease", "Coronary Artery Disease", FakeExplanationAgent("coronary artery disease", llm),
                       block(["LPA", "CDKN2B"], ["TCF7L2"], "cad")),
    ]


class SharedGeneTests(unittest.TestCase):
    def test_shared_genes_keep_each_direction(self):
        shared = shared_report_genes(contexts(FakeLLM("")))
        self.assertEqual([row["gene"] for row in shared], ["TCF7L2", "LPA"])
        self.assertEqual(shared[0]["directions"], {"type2_diabetes": "raises", "coronary_artery_disease": "lowers"})

    def test_literature_genes_fall_back_to_top_genes(self):
        no_overlap = contexts(FakeLLM(""))
        no_overlap[1].block = block(["APOE"], ["PCSK9"])
        self.assertEqual(shared_report_genes(no_overlap), [])
        self.assertEqual(literature_genes(no_overlap, []), ["TCF7L2", "APOE"])


class SideBySideTests(unittest.TestCase):
    def test_lists_each_disease_and_the_overlap(self):
        text = side_by_side_text(contexts(FakeLLM("")), shared_report_genes(contexts(FakeLLM(""))), "en")
        self.assertIn("- Type 2 Diabetes: raise the score: TCF7L2, CDKAL1; lower the score: LPA", text)
        self.assertIn("In more than one report: TCF7L2, LPA", text)
        self.assertNotRegex(text, r"\[\d+\]")

    def test_says_when_nothing_is_shared(self):
        ctx = contexts(FakeLLM(""))
        ctx[1].block = block(["APOE"], ["PCSK9"])
        self.assertIn("No gene appears in more than one of these reports.", side_by_side_text(ctx, [], "en"))
        self.assertIn("두 보고서에 공통으로 나오는 유전자는 없습니다.", side_by_side_text(ctx, [], "ko"))


class AnswerTests(unittest.TestCase):
    def test_prompt_forbids_risk_comparison_and_lists_shared_genes(self):
        llm = FakeLLM("TCF7L2 links both [1] and [4].")
        result = answer_cross_disease(pid=PID, question="Is my diabetes related to my heart disease?",
                                      contexts=contexts(llm), existing_references=[])
        prompt = llm.prompts[0]
        self.assertIn(CROSS_DISEASE_RULES, prompt)
        self.assertIn("Never compare, rank or combine risk across diseases", prompt)
        self.assertIn("- TCF7L2: among the largest risk-increasing contributions for Type 2 Diabetes; "
                      "among the largest risk-lowering contributions for Coronary Artery Disease", prompt)
        # The K-PREDICT path sends the model-safe summary text, not the detailed one.
        self.assertIn("safe t2d", prompt)
        self.assertNotIn("detailed t2d", prompt)
        self.assertIn("Every statement about research findings must cite", prompt)
        self.assertIn("Do not present broad cancer or cell-biology hallmarks", prompt)
        self.assertTrue(result["Store In History"])
        # The portal's side-by-side comes first, then the model's text.
        self.assertTrue(result["Generated Answer"].startswith("**Main genes in each report**"))
        self.assertTrue(result["Generated Answer"].endswith("TCF7L2 links both [1] and [2]."))

    def test_citations_are_renumbered_and_tagged_by_disease(self):
        llm = FakeLLM("See [1] and [3], not [99].")
        existing = [{"n": 1, "title": "Old", "gene": "X", "paperId": "PMID:old"}]
        result = answer_cross_disease(pid=PID, question="q", contexts=contexts(llm), existing_references=existing)
        # Literature genes are the two shared ones, so candidates are TCF7L2, LPA for
        # T2D (1-2), then TCF7L2, LPA for CAD (3-4); [99] is out of range and dropped.
        self.assertTrue(result["Generated Answer"].endswith("\n\nSee [2] and [3], not ."))
        by_n = {ref["n"]: ref for ref in result["References"]}
        self.assertEqual(by_n[2]["paperId"], "PMID:TCF7L2-type 2 diabetes")
        self.assertEqual(by_n[3]["paperId"], "PMID:TCF7L2-coronary artery disease")
        self.assertEqual(result["Cited By Disease"], {"type2_diabetes": {2}, "coronary_artery_disease": {3}})
        self.assertNotIn("cross_disease_slug", by_n[2])

    def test_each_disease_retrieves_its_own_phenotype(self):
        llm = FakeLLM("ok")
        ctx = contexts(llm)
        answer_cross_disease(pid=PID, question="q", contexts=ctx, existing_references=[], rerank=False)
        call = ctx[1].agent.evidence_agent.calls[0]
        self.assertEqual(call["requested_phenotypes"], ["coronary artery disease"])
        self.assertEqual(call["disease_intent"], "primary_disease")
        self.assertIs(call["rerank"], False)


class RareAndTraitTests(unittest.TestCase):
    def test_combined_answer_gets_rare_findings_and_traits(self):
        llm = FakeLLM("ok")
        ctx = contexts(llm)
        primary = ctx[0].agent
        primary.rare_findings_provider = trait_provider = lambda _pid: {}
        primary.trait_profile_provider = trait_provider
        primary._rare_findings_data = lambda _pid: {"findings": "made up"}
        primary._rare_findings_model_text = lambda _data: "- LDLR: panel alert; also linked to the Coronary Artery Disease panel"
        primary._trait_profile_text = lambda _pid: "- Lipids: LDL cholesterol: 97th percentile (top 5%)"
        answer_cross_disease(pid=PID, question="q", contexts=ctx, existing_references=[])
        prompt = llm.prompts[0]
        self.assertIn("Rare-variant findings:\n- LDLR: panel alert", prompt)
        self.assertIn("Continuous-trait PRS:\n- Lipids: LDL cholesterol", prompt)
        self.assertIn("Keep rare findings and the PRS as separate lines of evidence", prompt)
        self.assertIn("They are not measured values", prompt)
        self.assertNotIn("are not available to you", prompt)

    def test_without_the_data_the_answer_must_not_guess(self):
        llm = FakeLLM("ok")
        answer_cross_disease(pid=PID, question="q", contexts=contexts(llm), existing_references=[])
        prompt = llm.prompts[0]
        self.assertIn("Rare-variant findings are not available to you", prompt)
        self.assertIn("Continuous-trait PRS are not available to you", prompt)
        self.assertNotIn("Rare-variant findings:\n", prompt)


class CrossDiseaseRouteTests(unittest.TestCase):
    """Reuses the single-disease route fixtures (fake agents, two diseases)."""

    # Through the module, so the single-disease tests don't run twice.
    setUp = single_disease.IndividualConversationTests.setUp
    tearDown = single_disease.IndividualConversationTests.tearDown
    summarise = single_disease.IndividualConversationTests.summarise

    def ask_together(self, session_id: str, also: list[str]):
        return run_chat_request(ChatRequest(individual_id=PID, disease="breast_cancer", session_id=session_id,
                                            query="Do these share genes?", also_diseases=also))

    def test_requires_a_summary_for_every_disease(self):
        session_id = self.summarise("breast_cancer")["session_id"]
        with self.assertRaisesRegex(ValueError, "Summarise Type 2 Diabetes"):
            self.ask_together(session_id, ["type2_diabetes"])

    def test_stores_all_diseases_and_restores_them(self):
        session_id = self.summarise("breast_cancer")["session_id"]
        self.summarise("type2_diabetes", session_id)

        def fake_answer(**kwargs):
            self.assertEqual([c.slug for c in kwargs["contexts"]], ["breast_cancer", "type2_diabetes"])
            return {"Generated Answer": "Both [1].", "References": kwargs["existing_references"],
                    "Cited By Disease": {"type2_diabetes": {1}}, "Store In History": True}

        with patch("agents.cross_disease.answer_cross_disease", side_effect=fake_answer):
            answer = self.ask_together(session_id, ["type2_diabetes", "breast_cancer"])
        self.assertEqual(answer.answer, "Both [1].")
        stored = session_logs.load_session_log(PID, session_id)
        self.assertEqual(stored["messages"][-1]["diseases"], ["breast_cancer", "type2_diabetes"])
        self.assertEqual(stored["messages"][-1]["disease"], "breast_cancer")
        restored = session_conversation(session_id, plain_request(), individual_id=PID, cohort="1000_genomes")
        self.assertEqual(restored["messages"][-1]["diseases"], ["breast_cancer", "type2_diabetes"])
        self.assertIsNone(restored["messages"][0]["diseases"])

    def test_more_than_three_diseases_is_refused(self):
        session_id = self.summarise("breast_cancer")["session_id"]
        with self.assertRaisesRegex(ValueError, "at most 3"):
            self.ask_together(session_id, ["type2_diabetes", "gastric_cancer", "thyroid_cancer"])

if __name__ == "__main__":
    unittest.main()
