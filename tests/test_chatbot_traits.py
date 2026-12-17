"""Continuous-trait PRS in follow-up answers (decided 2026-12-17).

Summaries stay disease PRS + genes + literature; follow-ups may use the trait
PRS percentiles, as genetic predictions and a separate line of evidence.
"""
from __future__ import annotations

import unittest

from agents.explanation import TRAIT_PRS_RULES, trait_profile_model_text
from tests.test_chatbot_rare_variants import NO_FINDINGS, agent_with, ask

TRAITS = {
    "groups": [
        {"key": "lipids", "traits": [
            {"label": "LDL cholesterol", "applicable": True, "percentile": 97.4},
            {"label": "HDL cholesterol", "applicable": True, "percentile": 41.6},
            {"label": "Lipoprotein(a)", "applicable": False, "percentile": None},
        ]},
        {"key": "blood_pressure", "traits": [
            {"label": "Systolic blood pressure", "applicable": True, "percentile": 3.2},
        ]},
    ],
}


def agent_with_traits(trait_provider):
    agent, llm = agent_with(lambda _pid: NO_FINDINGS)
    agent.trait_profile_provider = trait_provider
    return agent, llm


class TraitTextTests(unittest.TestCase):
    def test_groups_rounds_and_marks_the_extremes(self):
        text = trait_profile_model_text(TRAITS)
        self.assertIn("not measured values", text)
        self.assertIn("- Lipids: LDL cholesterol: 97th percentile (top 5%); HDL cholesterol: 42nd percentile", text)
        self.assertIn("- Blood pressure: Systolic blood pressure: 3rd percentile (bottom 5%)", text)
        self.assertNotIn("Lipoprotein(a)", text)

    def test_nothing_applicable_gives_no_text(self):
        self.assertEqual(trait_profile_model_text({"groups": []}), "")
        self.assertEqual(trait_profile_model_text(None), "")


class FollowupTraitTests(unittest.TestCase):
    def test_trait_question_gets_the_percentiles_and_rules(self):
        agent, llm = agent_with_traits(lambda _pid: TRAITS)
        ask(agent, "Is this related to the patient's LDL cholesterol?")
        prompt = llm.prompts[-1]
        self.assertIn("Continuous-trait PRS:\n", prompt)
        self.assertIn("LDL cholesterol: 97th percentile (top 5%)", prompt)
        self.assertIn(TRAIT_PRS_RULES, prompt)
        self.assertIn("a Continuous traits panel of trait PRS percentiles", prompt)

    def test_patient_question_gets_traits_too(self):
        agent, llm = agent_with_traits(lambda _pid: TRAITS)
        ask(agent, "How should I read this patient's breast cancer result?")
        self.assertIn("Continuous-trait PRS:\n", llm.prompts[-1])

    def test_without_trait_data_the_chat_refuses_to_guess(self):
        agent, llm = agent_with_traits(None)
        ask(agent, "Does this patient have high LDL cholesterol?")
        prompt = llm.prompts[-1]
        self.assertIn("Continuous-trait PRS are not available to you", prompt)
        self.assertNotIn("Continuous-trait PRS:\n", prompt)
        self.assertNotIn("a Continuous traits panel", prompt)

    def test_a_failing_lookup_does_not_break_the_answer(self):
        def broken(_pid):
            raise ValueError("Individual is not present in the trait data")
        agent, llm = agent_with_traits(broken)
        result = ask(agent, "Is this related to the patient's LDL cholesterol?")
        self.assertIn("Model answer.", result["Generated Answer"])
        self.assertIn("Continuous-trait PRS are not available to you", llm.prompts[-1])


if __name__ == "__main__":
    unittest.main()
