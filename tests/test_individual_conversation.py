"""One conversation per individual: summaries and answers from several diseases share it.

Each answer still uses one disease's context; references are numbered across
the conversation and tagged with the diseases they were cited for.
"""
from __future__ import annotations

import unittest
from unittest.mock import patch

from fastapi import HTTPException
from starlette.requests import Request

import session_logs
from routes.chat import run_chat_request
from routes.reports import export_pdf_report
from routes.sessions import session_conversation
from routes.summary import run_summary_request
from schemas import ChatRequest, ReportPdfRequest, SummaryRequest

PID = "PUBLIC_TEST"


def ref(n: int, pmid: str) -> dict:
    return {"n": n, "title": f"Paper {pmid}", "gene": "GENE", "paperId": f"PMID:{pmid}"}


class FakeAgent:
    """Stands in for ExplanationAgent; records what each call received."""

    MAX_SUMMARY_GENES = 5

    def __init__(self, disease: str, summaries: dict, calls: list):
        self.disease = disease
        self.summaries = summaries
        self.calls = calls

    def build_explanation(self, pid, **_kwargs):
        text, refs = self.summaries[self.disease]
        return {
            "Simple Explanation": text,
            "Detailed Explanation": f"detailed {self.disease}",
            "References": refs,
            "RAG Context Compact": f"compact {self.disease}",
            "Model Safe Context": f"safe {self.disease}",
            "Report Payload": {"disease": self.disease, "references": refs},
            "Discussed Genes": [f"{self.disease}_GENE"],
            "Gene Count Used": 2,
        }

    def answer_followup(self, pid, question, **kwargs):
        self.calls.append({"disease": self.disease, **kwargs})
        existing = kwargs.get("existing_references") or []
        # As the real agent does: one new paper, merged after the existing ones.
        new_n = max((r["n"] for r in existing), default=0) + 1
        return {
            "Generated Answer": f"answer for {self.disease} [{new_n}]",
            "References": existing + [ref(new_n, f"{self.disease}-followup")],
            "Conversation State": {"active_genes": [f"{self.disease}_FOLLOWUP"]},
            "Store In History": True,
        }


def plain_request() -> Request:
    return Request({
        "type": "http", "method": "GET", "path": "/", "root_path": "", "scheme": "http",
        "query_string": b"", "headers": [], "client": ("127.0.0.1", 50000), "server": ("127.0.0.1", 9009),
    })


class IndividualConversationTests(unittest.TestCase):
    def setUp(self):
        with session_logs._MEMORY_SESSIONS_LOCK:
            session_logs._MEMORY_SESSIONS.clear()
        self.calls: list = []
        self.summaries = {
            "breast_cancer": ("Breast [1] and [2].", [ref(1, "1"), ref(2, "2")]),
            # Numbered from 1 by its own summary; PMID 2 is shared with breast.
            "type2_diabetes": ("Diabetes [1] and [2].", [ref(1, "2"), ref(2, "3")]),
        }

        def fake_agent(_model=None, *, cohort, disease, data_root=None):
            return FakeAgent(disease, self.summaries, self.calls)

        def public_disease(slug):
            from disease_registry import get_disease_config
            return get_disease_config(slug)

        self.patches = [
            patch.object(session_logs, "SESSION_LOGGING_ENABLED", False),
            patch("routes.summary.get_expl_agent", side_effect=fake_agent),
            patch("routes.chat.get_expl_agent", side_effect=fake_agent),
            # The public cohort enables only breast cancer; the conversation
            # logic is the same for any two diseases.
            patch("routes.summary.enabled_disease_config", side_effect=public_disease),
            patch("routes.chat.enabled_disease_config", side_effect=public_disease),
            patch("routes.reports.enabled_disease_config", side_effect=public_disease),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()
        with session_logs._MEMORY_SESSIONS_LOCK:
            session_logs._MEMORY_SESSIONS.clear()

    def summarise(self, disease: str, session_id: str | None = None) -> dict:
        return run_summary_request(SummaryRequest(individual_id=PID, disease=disease, session_id=session_id))

    def ask(self, disease: str, session_id: str, query: str = "Why?"):
        return run_chat_request(ChatRequest(individual_id=PID, disease=disease, session_id=session_id, query=query))

    def stored(self, session_id: str) -> dict:
        return session_logs.load_session_log(PID, session_id)

    def test_second_summary_joins_and_renumbers(self):
        first = self.summarise("breast_cancer")
        second = self.summarise("type2_diabetes", first["session_id"])

        self.assertEqual(second["session_id"], first["session_id"])
        self.assertEqual(first["simple_summary"], "Breast [1] and [2].")
        # PMID 2 keeps number 2; PMID 3 continues as 3.
        self.assertEqual(second["simple_summary"], "Diabetes [2] and [3].")
        by_n = {r["n"]: r for r in second["references"]}
        self.assertEqual(sorted(by_n), [1, 2, 3])
        self.assertEqual(by_n[1]["diseases"], ["breast_cancer"])
        self.assertEqual(by_n[2]["diseases"], ["breast_cancer", "type2_diabetes"])
        self.assertEqual(by_n[3]["diseases"], ["type2_diabetes"])

        session = self.stored(first["session_id"])
        self.assertEqual(set(session["diseases"]), {"breast_cancer", "type2_diabetes"})
        # Each block keeps its summary's own numbering for its model context.
        self.assertEqual(
            [r["paperId"] for r in session["diseases"]["type2_diabetes"]["summary_references"]],
            ["PMID:2", "PMID:3"],
        )
        self.assertEqual([m["disease"] for m in session["messages"]], ["breast_cancer", "type2_diabetes"])

    def test_followup_uses_only_the_selected_disease_context(self):
        session_id = self.summarise("breast_cancer")["session_id"]
        self.summarise("type2_diabetes", session_id)
        self.ask("breast_cancer", session_id)
        answer = self.ask("type2_diabetes", session_id)

        call = self.calls[-1]
        self.assertEqual(call["summary_context"]["Model Safe Context"], "safe type2_diabetes")
        self.assertEqual(call["summary_context"]["References"], self.summaries["type2_diabetes"][1])
        # Public history: this disease's messages only.
        self.assertTrue(all("Breast" not in text and "breast" not in text for text in call["conversation_history"]))
        self.assertEqual(call["conversation_state"]["active_genes"], ["type2_diabetes_GENE"])

        session = self.stored(session_id)
        self.assertEqual(session["diseases"]["type2_diabetes"]["conversation_state"]["active_genes"], ["type2_diabetes_FOLLOWUP"])
        self.assertEqual(session["diseases"]["breast_cancer"]["conversation_state"]["active_genes"], ["breast_cancer_FOLLOWUP"])
        self.assertEqual([m["disease"] for m in session["messages"][-2:]], ["type2_diabetes"] * 2)
        cited = next(r for r in answer.references if f"[{r.n}]" in answer.answer)
        self.assertEqual(cited.diseases, ["type2_diabetes"])

    def test_followup_without_a_summary_keeps_state_outside_the_blocks(self):
        session_id = self.summarise("breast_cancer")["session_id"]
        self.ask("type2_diabetes", session_id)
        session = self.stored(session_id)
        self.assertNotIn("type2_diabetes", session["diseases"])
        self.assertEqual(session["followup_states"]["type2_diabetes"]["active_genes"], ["type2_diabetes_FOLLOWUP"])

    def test_restore_returns_every_disease(self):
        session_id = self.summarise("breast_cancer")["session_id"]
        self.summarise("type2_diabetes", session_id)
        result = session_conversation(session_id, plain_request(), individual_id=PID, cohort="1000_genomes")
        self.assertEqual([m["disease"] for m in result["messages"]], ["breast_cancer", "type2_diabetes"])
        self.assertEqual(set(result["summarised_diseases"]), {"breast_cancer", "type2_diabetes"})
        self.assertEqual(len(result["references"]), 3)
        self.assertNotIn("diseases", result)  # model context and report payloads stay on the server
        for individual_id, cohort in (("OTHER", "1000_genomes"), (PID, "kpredict")):
            with self.subTest(individual_id=individual_id, cohort=cohort):
                with self.assertRaises(HTTPException) as raised:
                    with patch("routes.sessions.require_kpredict_access"):
                        session_conversation(session_id, plain_request(), individual_id=individual_id, cohort=cohort)
                self.assertEqual(raised.exception.status_code, 404)

    def test_pdf_uses_the_requested_disease_block(self):
        session_id = self.summarise("breast_cancer")["session_id"]
        self.summarise("type2_diabetes", session_id)
        seen = {}

        def fake_pdf(session, **_kwargs):
            seen.update(session)
            return b"%PDF-test"

        with patch("routes.reports.build_pdf_report", side_effect=fake_pdf):
            export_pdf_report(ReportPdfRequest(session_id=session_id, individual_id=PID, disease="type2_diabetes"), plain_request())
        self.assertEqual(seen["report_payload"]["disease"], "type2_diabetes")
        self.assertEqual([r["paperId"] for r in seen["references"]], ["PMID:2", "PMID:3"])
        self.assertTrue(all(m["disease"] == "type2_diabetes" for m in seen["messages"]))

        with self.assertRaises(HTTPException) as raised:
            export_pdf_report(ReportPdfRequest(session_id=session_id, individual_id=PID, disease="gastric_cancer"), plain_request())
        self.assertEqual(raised.exception.status_code, 404)

    def test_session_from_another_cohort_is_not_reused(self):
        session_id = self.summarise("breast_cancer")["session_id"]
        session = self.stored(session_id)
        session["cohort"] = "kpredict"
        session_logs.maybe_save_session_log(PID, session_id, session)
        again = self.summarise("type2_diabetes", session_id)
        self.assertNotEqual(again["session_id"], session_id)


class LegacySessionTests(unittest.TestCase):
    def test_single_disease_session_becomes_one_block(self):
        legacy = {
            "session_id": "old",
            "individual_id": PID,
            "disease": "breast_cancer",
            "cohort": "1000_genomes",
            "simple_summary": "Old summary [1].",
            "model_safe_context": "old safe context",
            "report_payload": {"x": 1},
            "references": [ref(1, "9")],
            "conversation_state": {"active_genes": ["G"]},
            "messages": [{"role": "assistant", "type": "summary", "content": "Old summary [1]."}],
        }
        payload = session_logs._normalize_legacy_payload(legacy)
        block = payload["diseases"]["breast_cancer"]
        self.assertEqual(block["model_safe_context"], "old safe context")
        self.assertEqual(block["summary_references"][0]["paperId"], "PMID:9")
        self.assertEqual(payload["messages"][0]["disease"], "breast_cancer")
        self.assertEqual(payload["references"][0]["diseases"], ["breast_cancer"])
        # Normalising twice changes nothing.
        self.assertEqual(session_logs._normalize_legacy_payload(payload)["diseases"].keys(), {"breast_cancer"})


if __name__ == "__main__":
    unittest.main()
