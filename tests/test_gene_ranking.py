from __future__ import annotations

import unittest
from unittest.mock import Mock, patch

import pandas as pd
from fastapi import HTTPException
from starlette.requests import Request

from routes.plots import gene_ranking
from schemas import PlotsRequest


class GeneRankingTests(unittest.TestCase):
    def test_public_ranking_uses_the_summary_gene_agent(self):
        agent = Mock()
        agent.get_top_genes.return_value = (
            pd.DataFrame({"Gene": ["A", "B"], "contribution": [2.0, 1.0]}),
            pd.DataFrame(),
        )
        agent.get_bottom_genes.return_value = pd.DataFrame({"Gene": ["Z"], "contribution": [-1.5]})
        request = Request({"type": "http", "headers": []})

        with patch("runtime_agents.get_runtime_agents", return_value={"gene_agent": agent}):
            result = gene_ranking(
                PlotsRequest(individual_id="HG00436", disease="breast_cancer", cohort="1000_genomes"),
                request,
            )

        agent.get_top_genes.assert_called_once_with("HG00436", top_n=5)
        agent.get_bottom_genes.assert_called_once_with("HG00436", bottom_n=5)
        self.assertEqual(result["top"], [{"gene": "A", "contribution": 2.0}, {"gene": "B", "contribution": 1.0}])
        self.assertEqual(result["bottom"], [{"gene": "Z", "contribution": -1.5}])

    def test_kpredict_ranking_requires_access(self):
        request = Request({"type": "http", "headers": []})
        with self.assertRaises(HTTPException):
            gene_ranking(
                PlotsRequest(individual_id="KP-1", disease="breast_cancer", cohort="kpredict"),
                request,
            )


if __name__ == "__main__":
    unittest.main()
