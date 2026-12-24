from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from literature_index import POOL_MANIFEST_NAME, build_index_overview, load_pool_manifest

LABELS = {"breast cancer": "Breast Cancer", "colorectal cancer": "Colorectal Cancer"}


def inventory(genes):
    return {"document_count": sum(sum(g.get("pools", {}).values()) for g in genes), "genes": genes}


class IndexOverviewTests(unittest.TestCase):
    def test_empty_pools_come_from_the_manifest(self):
        manifest = {"source": "pubmed_bulk", "pubtator_release": "2026-11-17", "built": "2026-12-23T23:01:00+00:00",
                    "pools": [{"gene": "ESR1", "phenotype": None}, {"gene": "ESR1", "phenotype": "breast cancer"},
                              {"gene": "ESR1", "phenotype": "colorectal cancer"},
                              {"gene": "LOC1", "phenotype": None}]}
        inv = inventory([{"gene": "ESR1", "pools": {"general": 3, "phenotype": 2}, "phenotypes": {"breast cancer": 2}}])
        overview = build_index_overview(inv, manifest, disease_labels=LABELS, live_search=False)

        esr1 = next(g for g in overview["genes"] if g["gene"] == "ESR1")
        self.assertEqual([(p["label"], p["documents"]) for p in esr1["pools"]],
                         [("General", 3), ("Breast Cancer", 2), ("Colorectal Cancer", 0)])
        self.assertTrue(esr1["has_empty_disease_pool"])
        # A gene whose only pool came back empty is still listed.
        loc1 = next(g for g in overview["genes"] if g["gene"] == "LOC1")
        self.assertEqual(loc1["documents"], 0)
        self.assertEqual((overview["pool_count"], overview["empty_pool_count"]), (4, 2))
        self.assertEqual([(c["label"], c["pools"], c["empty"]) for c in overview["coverage"]],
                         [("Breast Cancer", 1, 0), ("Colorectal Cancer", 1, 1)])
        self.assertEqual(overview["pubtator_release"], "2026-11-17")

    def test_live_search_index_without_manifest(self):
        inv = inventory([{"gene": "TP53", "pools": {"general": 4, "phenotype": 1}, "phenotypes": {"breast cancer": 1}}])
        overview = build_index_overview(inv, None, disease_labels=LABELS, live_search=True)

        self.assertEqual(overview["source"], "live_search")
        self.assertEqual(overview["coverage"], [])
        self.assertEqual([p["documents"] for p in overview["genes"][0]["pools"]], [4, 1])
        self.assertFalse(overview["genes"][0]["has_empty_disease_pool"])

    def test_pools_added_by_live_search_are_shown_but_not_counted_as_coverage(self):
        manifest = {"pools": [{"gene": "ESR1", "phenotype": None}]}
        inv = inventory([{"gene": "ESR1", "pools": {"general": 2, "phenotype": 1}, "phenotypes": {"breast cancer": 1}}])
        overview = build_index_overview(inv, manifest, disease_labels=LABELS, live_search=True)

        self.assertEqual([p["label"] for p in overview["genes"][0]["pools"]], ["General", "Breast Cancer"])
        self.assertEqual(overview["coverage"], [])

    def test_manifest_is_optional(self):
        with tempfile.TemporaryDirectory() as folder:
            self.assertIsNone(load_pool_manifest(Path(folder)))
            (Path(folder) / POOL_MANIFEST_NAME).write_text(json.dumps({"pools": []}))
            self.assertEqual(load_pool_manifest(Path(folder)), {"pools": []})


if __name__ == "__main__":
    unittest.main()
