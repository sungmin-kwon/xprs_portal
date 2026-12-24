"""Overview of the literature index for the admin page.

The bulk build (`scripts/build_bulk_literature.py`) saves `pool_manifest.json` next to the Chroma
files. It lists every pool the build made, including empty ones. An empty pool leaves no trace in
Chroma, so without the manifest the page could not tell "built, no papers" from "never built".
"""
from __future__ import annotations

import json
import statistics
from pathlib import Path
from typing import Any

POOL_MANIFEST_NAME = "pool_manifest.json"


def load_pool_manifest(chroma_dir: Path) -> dict[str, Any] | None:
    """Return the build's pool manifest, or None when the index has none (e.g. a live-search index)."""
    path = Path(chroma_dir) / POOL_MANIFEST_NAME
    if not path.is_file():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def build_index_overview(
    inventory: dict[str, Any],
    manifest: dict[str, Any] | None,
    *,
    disease_labels: dict[str, str],
    live_search: bool,
) -> dict[str, Any]:
    """Combine Chroma's per-gene counts with the build's pool list.

    `inventory` is `RAGAgent.pool_document_counts()`: per gene, document counts by pool type
    (`pools`) and by disease-pool phenotype (`phenotypes`). `disease_labels` maps a disease
    pool's phenotype string to the portal's display name.

    Returns one row per gene with its pools in display order (general first) and, when a
    manifest exists, coverage by disease.
    """
    by_gene = {row["gene"]: row for row in inventory.get("genes", [])}
    built: dict[str, list[str | None]] = {}
    if manifest:
        for pool in manifest.get("pools", []):
            built.setdefault(pool["gene"], []).append(pool.get("phenotype"))

    genes = []
    for gene in sorted(set(by_gene) | set(built), key=str.casefold):
        counts = by_gene.get(gene, {})
        phenotype_counts = dict(counts.get("phenotypes") or {})
        general = int((counts.get("pools") or {}).get("general", 0))
        pools = []
        if general or None in built.get(gene, []):
            pools.append({"pool": "general", "phenotype": None, "label": "General", "documents": general})
        # Disease pools: the ones the build made (possibly empty), then any added by live search.
        disease_pools = [p for p in built.get(gene, []) if p]
        disease_pools += sorted(p for p in phenotype_counts if p not in disease_pools)
        for phenotype in disease_pools:
            pools.append({
                "pool": "phenotype",
                "phenotype": phenotype,
                "label": disease_labels.get(phenotype, phenotype.capitalize()),
                "documents": int(phenotype_counts.get(phenotype, 0)),
            })
        genes.append({
            "gene": gene,
            "documents": sum(p["documents"] for p in pools),
            "has_empty_disease_pool": any(p["pool"] == "phenotype" and not p["documents"] for p in pools),
            "pools": pools,
        })

    # Coverage counts only the pools the build made, so live-search additions don't skew it.
    per_disease: dict[str, list[int]] = {}
    for row in genes:
        built_here = set(built.get(row["gene"], []))
        for pool in row["pools"]:
            if pool["pool"] == "phenotype" and pool["phenotype"] in built_here:
                per_disease.setdefault(pool["phenotype"], []).append(pool["documents"])
    coverage = []
    for phenotype, sizes in sorted(per_disease.items(), key=lambda item: disease_labels.get(item[0], item[0])):
        coverage.append({
            "phenotype": phenotype,
            "label": disease_labels.get(phenotype, phenotype.capitalize()),
            "pools": len(sizes),
            "empty": sum(1 for n in sizes if n == 0),
            "median_documents": round(float(statistics.median(sizes)), 1),
        })

    pool_rows = [p for row in genes for p in row["pools"]]
    return {
        "source": (manifest or {}).get("source") or "live_search",
        "pubtator_release": (manifest or {}).get("pubtator_release"),
        "built": (manifest or {}).get("built"),
        "live_search": live_search,
        "document_count": int(inventory.get("document_count", 0)),
        "gene_count": len(genes),
        "pool_count": len(pool_rows),
        "empty_pool_count": sum(1 for p in pool_rows if not p["documents"]),
        "coverage": coverage,
        "genes": genes,
    }
