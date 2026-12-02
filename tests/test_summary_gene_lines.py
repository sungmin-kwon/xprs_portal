from __future__ import annotations

import json
import unittest

from agents.explanation import ExplanationAgent


class ScriptedLLM:
    """Returns scripted JSON replies in order and records each request."""

    model = "scripted"

    def __init__(self, replies: list[dict]):
        self.replies = list(replies)
        self.requests: list[str] = []

    def chat(self, messages, timeout=None):
        self.requests.append(messages[-1]["content"])
        return json.dumps(self.replies.pop(0))


def agent_with(llm) -> ExplanationAgent:
    return ExplanationAgent(llm=llm, gene_agent=None, evidence_agent=None, ot_agent=None)


GENES = [{"gene": "ATE1", "evidence_context": "x"}, {"gene": "STRADB", "evidence_context": "y"}]


class GeneGroupRetryTests(unittest.TestCase):
    def test_empty_gene_is_retried_once_for_that_gene_only(self):
        llm = ScriptedLLM([
            {"items": [{"gene": "ATE1", "disease_relevance": "ATE1 text."}, {"gene": "STRADB", "disease_relevance": ""}]},
            {"items": [{"gene": "STRADB", "disease_relevance": "No link was found in the literature retrieved for this report."}]},
        ])
        result = agent_with(llm)._draft_gene_group_with_retry(group_label="Top", genes=GENES, language="en")
        self.assertEqual(set(result), {"ATE1", "STRADB"})
        self.assertEqual(len(llm.requests), 2)
        self.assertIn('"STRADB"', llm.requests[1])
        self.assertNotIn('"ATE1"', llm.requests[1])

    def test_gene_still_missing_after_retry_is_left_out(self):
        llm = ScriptedLLM([
            {"items": [{"gene": "ATE1", "disease_relevance": "ATE1 text."}]},
            {"items": []},
        ])
        result = agent_with(llm)._draft_gene_group_with_retry(group_label="Top", genes=GENES, language="en")
        self.assertEqual(set(result), {"ATE1"})

    def test_no_retry_when_every_gene_has_text(self):
        llm = ScriptedLLM([
            {"items": [{"gene": "ATE1", "disease_relevance": "a."}, {"gene": "STRADB", "disease_relevance": "b."}]},
        ])
        agent_with(llm)._draft_gene_group_with_retry(group_label="Top", genes=GENES, language="en")
        self.assertEqual(len(llm.requests), 1)

    def test_prompt_forbids_empty_descriptions(self):
        llm = ScriptedLLM([{"items": [{"gene": "ATE1", "disease_relevance": "a."}, {"gene": "STRADB", "disease_relevance": "b."}]}])
        agent_with(llm)._draft_gene_group_with_retry(group_label="Top", genes=GENES, language="en")
        self.assertIn("must get a non-empty disease_relevance", llm.requests[0])



class GeneLineMessageTests(unittest.TestCase):
    def test_reader_facing_messages_exist_in_both_languages(self):
        from text_utils import ui_label
        for key in ("gene_literature_not_found", "gene_summary_unavailable"):
            for language in ("en", "ko"):
                text = ui_label(language, key)
                self.assertTrue(text and text != key, f"{key}/{language}")
                self.assertNotIn("fallback retrieval", text)
                self.assertNotIn("background", text)


if __name__ == "__main__":
    unittest.main()
