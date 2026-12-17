"""Static guards for the workspace's stand-out lists and disease-mention hint.

Both run in the browser from data already on the page; these tests keep the
pieces they rely on from drifting apart.
"""
from __future__ import annotations

import re
import unittest
from pathlib import Path

from disease_registry import list_diseases

STATIC = Path(__file__).resolve().parents[1] / "static"


def object_keys(script: str, name: str) -> set[str]:
    """Top-level keys of a `const NAME = { ... };` literal in a script."""
    body = re.search(rf"const {name} = \{{(.*?)\n\}};", script, re.S)
    if not body:
        raise AssertionError(f"{name} not found")
    return set(re.findall(r"^\s{2}([a-z0-9_]+):", body.group(1), re.M))


class MentionHintTests(unittest.TestCase):
    script = (STATIC / "dashboard.js").read_text(encoding="utf-8")

    def test_every_disease_has_mention_terms_and_a_korean_name(self):
        # A disease added to the registry without terms would never trigger
        # the hint; without a Korean name the hint would show its slug.
        slugs = {config.slug for config in list_diseases()}
        self.assertLessEqual(slugs, object_keys(self.script, "DISEASE_MENTION_TERMS"))
        self.assertLessEqual(slugs, object_keys(self.script, "DISEASE_NAMES_KO"))

    def test_hint_strings_exist_in_both_languages(self):
        for key in ("mentionOther", "mentionCombined", "mentionUnavailable", "askWithDisease", "dismissHint"):
            with self.subTest(key=key):
                self.assertEqual(self.script.count(f"    {key}:"), 2)

    def test_hint_has_a_place_above_the_input(self):
        html = (STATIC / "workspace.html").read_text(encoding="utf-8")
        self.assertLess(html.index('id="mention-hint"'), html.index('id="user-input"'))
        self.assertGreater(html.index('id="mention-hint"'), html.index('id="chat"'))


class StandoutTests(unittest.TestCase):
    script = (STATIC / "workspace.js").read_text(encoding="utf-8")

    def test_strings_exist_in_both_languages(self):
        for key in ("standoutTop", "standoutAlert", "standoutCarrier", "standoutTraits",
                    "standoutPrsNote", "standoutRareNote", "standoutTraitNote"):
            with self.subTest(key=key):
                self.assertEqual(self.script.count(f"    {key}:"), 2)

    def test_prs_and_rare_variant_lists_stay_separate(self):
        # Common- and rare-variant evidence are never combined (README); each
        # list carries the note that says so.
        self.assertIn('note: wt("standoutPrsNote")', self.script)
        self.assertIn('note: wt("standoutRareNote")', self.script)

    def test_panel_exists(self):
        html = (STATIC / "workspace.html").read_text(encoding="utf-8")
        self.assertIn('id="workspace-standout"', html)


if __name__ == "__main__":
    unittest.main()


class SummaryMarkerTests(unittest.TestCase):
    script = (STATIC / "dashboard.js").read_text(encoding="utf-8")
    workspace = (STATIC / "workspace.js").read_text(encoding="utf-8")

    def test_disease_list_marks_summaries_in_both_languages(self):
        for key in ("summarised", "percentileHint"):
            with self.subTest(key=key):
                self.assertEqual(self.workspace.count(f"    {key}:"), 2)
        self.assertIn('"xprs:summaries-changed", renderDiseaseList', self.workspace)

    def test_summary_rows_are_tagged_when_generated_and_restored(self):
        self.assertIn('kind: "summary",', self.script)
        self.assertIn('kind: message.type === "summary" ? "summary" : undefined,', self.script)
