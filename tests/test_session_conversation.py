"""The workspace restores an individual's conversation from the server after a page load."""
from __future__ import annotations

import unittest
from unittest.mock import patch

from fastapi import HTTPException
from starlette.requests import Request

import session_logs
from routes.sessions import session_conversation


def plain_request() -> Request:
    return Request({
        "type": "http",
        "method": "GET",
        "path": "/api/session/x/conversation",
        "root_path": "",
        "scheme": "http",
        "query_string": b"",
        "headers": [],
        "client": ("127.0.0.1", 50000),
        "server": ("127.0.0.1", 9009),
    })


def stored_session(cohort: str = "1000_genomes") -> dict:
    return {
        "session_id": "session-one",
        "individual_id": "PUBLIC_TEST",
        "disease": "breast_cancer",
        "cohort": cohort,
        "language": "en",
        "generation_model": "openai/gpt-6-sol",
        "model_safe_context": "context that must stay on the server",
        "report_payload": {"percentile": 97.0},
        "messages": [
            {"role": "assistant", "type": "summary", "content": "Summary text", "timestamp": "t"},
            {"role": "user", "type": "followup", "content": "Why?", "timestamp": "t"},
            {"role": "assistant", "type": "followup_answer", "content": "Because.", "answer_id": "a1"},
        ],
    }


class SessionConversationTests(unittest.TestCase):
    def setUp(self):
        with session_logs._MEMORY_SESSIONS_LOCK:
            session_logs._MEMORY_SESSIONS.clear()

    def tearDown(self):
        with session_logs._MEMORY_SESSIONS_LOCK:
            session_logs._MEMORY_SESSIONS.clear()

    def save(self, payload: dict) -> None:
        with patch.object(session_logs, "SESSION_LOGGING_ENABLED", False):
            session_logs.maybe_save_session_log(payload["individual_id"], payload["session_id"], payload)

    def test_returns_only_the_visible_messages(self):
        self.save(stored_session())
        result = session_conversation(
            "session-one", plain_request(),
            individual_id="PUBLIC_TEST", disease="breast_cancer", cohort="1000_genomes",
        )
        self.assertEqual(
            [(m["role"], m["content"]) for m in result["messages"]],
            [("assistant", "Summary text"), ("user", "Why?"), ("assistant", "Because.")],
        )
        self.assertEqual(result["generation_model"], "openai/gpt-6-sol")
        self.assertNotIn("model_safe_context", result)
        self.assertNotIn("report_payload", result)

    def test_other_individual_or_cohort_is_not_found(self):
        self.save(stored_session())
        for individual_id, cohort in (("OTHER", "1000_genomes"), ("PUBLIC_TEST", "kpredict")):
            with self.subTest(individual_id=individual_id, cohort=cohort):
                with self.assertRaises(HTTPException) as raised:
                    with patch("routes.sessions.require_kpredict_access"):
                        session_conversation(
                            "session-one", plain_request(),
                            individual_id=individual_id, cohort=cohort,
                        )
                self.assertEqual(raised.exception.status_code, 404)

    def test_a_disease_from_an_older_page_is_ignored(self):
        # The conversation now spans diseases; older pages still send one.
        self.save(stored_session())
        result = session_conversation(
            "session-one", plain_request(),
            individual_id="PUBLIC_TEST", disease="type2_diabetes", cohort="1000_genomes",
        )
        self.assertEqual({m["disease"] for m in result["messages"]}, {"breast_cancer"})

    def test_private_cohort_session_needs_access(self):
        self.save(stored_session(cohort="kpredict"))
        with self.assertRaises(HTTPException) as raised:
            session_conversation(
                "session-one", plain_request(),
                individual_id="PUBLIC_TEST", disease="breast_cancer", cohort="kpredict",
            )
        self.assertEqual(raised.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
