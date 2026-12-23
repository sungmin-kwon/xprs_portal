"""Bulk literature build (scripts/build_bulk_literature.py) on small made-up inputs."""
from __future__ import annotations

import gzip
import tempfile
import unittest
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from scripts import build_bulk_literature as build


def gz(path: Path, lines: list[str]) -> Path:
    with gzip.open(path, "wt", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n")
    return path


PUBMED_XML = b"""<?xml version="1.0"?>
<PubmedArticleSet>
 <PubmedArticle>
  <MedlineCitation>
   <PMID>111</PMID>
   <Article>
    <Journal><JournalIssue><PubDate><Year>2024</Year></PubDate></JournalIssue><Title>Test Journal</Title></Journal>
    <ArticleTitle>TOX3 variants in <i>breast cancer</i></ArticleTitle>
    <Abstract>
     <AbstractText Label="BACKGROUND">TOX3 was studied in breast carcinoma patients.</AbstractText>
     <AbstractText>Second part.</AbstractText>
    </Abstract>
    <AuthorList><Author><LastName>Kim</LastName><Initials>S</Initials></Author></AuthorList>
   </Article>
  </MedlineCitation>
  <PubmedData><ArticleIdList>
   <ArticleId IdType="pubmed">111</ArticleId><ArticleId IdType="doi">10.1/x</ArticleId><ArticleId IdType="pmc">PMC9</ArticleId>
  </ArticleIdList></PubmedData>
 </PubmedArticle>
</PubmedArticleSet>"""


class MappingTests(unittest.TestCase):
    def test_official_symbols_win_and_ambiguous_synonyms_are_dropped(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = gz(Path(tmp) / "Homo_sapiens.gene_info.gz", [
                "#tax_id\tGeneID\tSymbol\tLocusTag\tSynonyms",
                "9606\t1\tTOX3\t-\tCAGF9|TNRC9",
                "9606\t2\tOTHER\t-\tTOX3|SHARED",
                "9606\t3\tTHIRD\t-\tSHARED",
                "10090\t9\tTox3\t-\t-",
            ])
            mapping = build.gene_symbol_map(path)
        self.assertEqual(mapping["TOX3"], "1")      # official symbol, not gene 2's synonym
        self.assertEqual(mapping["TNRC9"], "1")     # unambiguous synonym
        self.assertNotIn("SHARED", mapping)         # synonym of two genes
        self.assertEqual(len([v for v in mapping.values() if v == "9"]), 0)  # mouse gene ignored

    def test_disease_concepts_are_assigned_by_the_words_used(self):
        names = {"breast_cancer": {"breast cancer"}, "uterine_cancer": {"uterine cancer", "endometrial cancer"},
                 "colorectal_cancer": {"colorectal cancer"}}
        assigned = build.map_mesh_to_diseases({
            "MESH:D001943": Counter({"breast cancer": 90, "bc": 10}),
            "MESH:D016889": Counter({"endometrial cancer": 50}),
            "MESH:D009369": Counter({"cancer": 80, "breast cancer": 10, "colon cancer": 10}),
        }, names)
        self.assertEqual([row["concept"] for row in assigned["breast_cancer"]], ["MESH:D001943"])
        self.assertEqual([row["concept"] for row in assigned["uterine_cancer"]], ["MESH:D016889"])
        self.assertNotIn("colorectal_cancer", assigned)  # generic 'cancer' concept is not taken

    def test_reviewed_drops_and_additions(self):
        reviewed = build.apply_mesh_review({
            "breast_cancer": [{"concept": "MESH:D001943"}, {"concept": "MESH:C565336"}],
            "coronary_artery_disease": [{"concept": "MESH:D003324"}],
        })
        self.assertEqual([r["concept"] for r in reviewed["breast_cancer"]], ["MESH:D001943"])
        self.assertEqual([r["concept"] for r in reviewed["coronary_artery_disease"]], ["MESH:D003324", "MESH:D003327"])
        self.assertEqual([r["concept"] for r in reviewed["uterine_cancer"]], ["MESH:D014594"])
        self.assertEqual(build.apply_mesh_review(reviewed), reviewed)

    def test_relation_ends(self):
        self.assertEqual(build.parse_relation_end("Gene|7157"), ("gene", "7157"))
        self.assertEqual(build.parse_relation_end("Disease|MESH:D001943"), ("disease", "MESH:D001943"))


class CandidateTests(unittest.TestCase):
    def test_tiers_then_newest_first(self):
        order = build.rank_pool({10, 20, 30, 40, 50}, first={10}, second={20, 40})
        self.assertEqual(order, [10, 40, 20, 50, 30])

    def test_symbol_named_papers_come_first(self):
        order = build.rank_pool({10, 20, 30, 40, 50}, first={10}, second={20, 40}, named={30, 20})
        self.assertEqual(order, [20, 30, 10, 40, 50])

    def test_animal_only_means_other_species_and_never_human(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = gz(Path(tmp) / "species2pubtator3.gz", [
                "1\tSpecies\t10090\tmice\tPubTator3",          # mouse only -> dropped
                "2\tSpecies\t10090\tmice\tPubTator3",
                "2\tSpecies\t9606\tpatients\tPubTator3",       # mouse and human -> kept
                "3\tSpecies\t9606\thuman\tPubTator3",          # human -> kept
                "5\tSpecies\t10116\trat\tPubTator3",           # not a candidate
            ])
            dropped = build.animal_only_papers(path, {1, 2, 3, 4})
        self.assertEqual(dropped, {1})

    def test_summary_genes_skip_regions_and_repeats(self):
        self.assertEqual(build.summary_genes(["TOX3", "TOX3*", "NA_12"], ["LPA"]), ["TOX3", "LPA"])


class PaperTests(unittest.TestCase):
    def test_pubmed_xml_becomes_a_paper_without_a_citation_count(self):
        paper = build.parse_pubmed_xml(PUBMED_XML)[111]
        self.assertEqual(paper["title"], "TOX3 variants in breast cancer")
        self.assertEqual(paper["abstract"], "BACKGROUND: TOX3 was studied in breast carcinoma patients.\nSecond part.")
        self.assertEqual((paper["year"], paper["pmcid"], paper["doi"], paper["authors"]), (2024, "PMC9", "10.1/x", "Kim S"))
        self.assertIsNone(paper["citationCount"])
        self.assertEqual(paper["url"], "https://pmc.ncbi.nlm.nih.gov/articles/PMC9/")

    def test_selection_needs_the_gene_and_the_disease_in_title_or_abstract(self):
        papers = build.parse_pubmed_xml(PUBMED_XML)
        papers[222] = {**papers[111], "pmid": "222", "title": "Another gene", "abstract": "No symbol here."}
        papers[333] = {**papers[111], "pmid": "333", "title": "TOX3 in tissue", "abstract": "TOX3 expression only."}
        words = {(111, "breast_cancer"): {"breast carcinoma"}, (333, "breast_cancer"): {"breast cancer"}}
        chosen = build.select_pool_papers({"gene": "TOX3", "disease": "breast_cancer", "pmids": [333, 222, 111]},
                                          papers, words)
        self.assertEqual([p["pmid"] for p in chosen], ["111"])  # 222 lacks the gene, 333 the disease
        general = build.select_pool_papers({"gene": "TOX3", "disease": None, "pmids": [333, 222, 111]}, papers, {})
        self.assertEqual([p["pmid"] for p in general], ["333", "111"])

    def test_short_symbols_are_validated_by_the_gene_id_link(self):
        myc = {"pmid": "444", "title": "MYC drives tumour growth", "abstract": "MYC amplification in a cohort.",
               "citationCount": None}
        no_symbol = {"pmid": "555", "title": "Oncogene study", "abstract": "No symbol named.", "citationCount": None}
        chosen = build.select_pool_papers({"gene": "MYC", "disease": None, "pmids": [444, 555]},
                                          {444: myc, 555: no_symbol}, {})
        self.assertEqual([p["pmid"] for p in chosen], ["444"])
        self.assertEqual(chosen[0]["gene_identity_method"], "ncbi_gene_id_link")
        from reference_utils import paper_gene_identity_is_valid
        self.assertTrue(paper_gene_identity_is_valid(chosen[0], "MYC"))
        # A longer symbol keeps the portal's ordinary check.
        self.assertFalse(build.accept_linked_short_symbol({"title": "ESR1", "abstract": ""}, "ESR1"))

    def test_parallel_selection_matches_serial_order(self):
        papers = build.parse_pubmed_xml(PUBMED_XML)
        papers[333] = {**papers[111], "pmid": "333", "title": "TOX3 in tissue", "abstract": "TOX3 expression only."}
        words = {(111, "breast_cancer"): {"breast carcinoma"}}
        pools = [{"gene": "TOX3", "disease": None, "pmids": [333, 111]},
                 {"gene": "TOX3", "disease": "breast_cancer", "pmids": [333, 111]},
                 {"gene": "LPA", "disease": None, "pmids": [111]}]
        serial = build.select_all_pools(pools, papers, words, workers=1)
        parallel = build.select_all_pools(pools, papers, words, workers=2)
        self.assertEqual([[p["pmid"] for p in s] for s in parallel], [["333", "111"], ["111"], []])
        self.assertEqual(parallel, serial)

    def test_short_disease_words_are_ignored(self):
        self.assertFalse(build.names_disease({"title": "BC in a cohort", "abstract": ""}, {"bc"}))


class FetchGuardTests(unittest.TestCase):
    def test_us_daytime(self):
        self.assertTrue(build.us_daytime(datetime(2026, 12, 16, 17, 0, tzinfo=timezone.utc)))   # Wed 12:00 ET
        self.assertFalse(build.us_daytime(datetime(2026, 12, 17, 5, 0, tzinfo=timezone.utc)))   # Thu 00:00 ET
        self.assertFalse(build.us_daytime(datetime(2026, 12, 19, 17, 0, tzinfo=timezone.utc)))  # Saturday


if __name__ == "__main__":
    unittest.main()
