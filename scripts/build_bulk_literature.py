"""Pre-index literature from the NCBI bulk files (PubTator3, gene2pubmed) into the portal's pools.

Replaces the per-summary live search (plan of 2026-12-17). Stages run in order
and each saves its output under --work-dir, so a stage can be re-run alone:

  download    the six NCBI files, with a manifest of sizes and release dates
  pools       summary genes per disease for both cohorts (top/bottom 5, as summaries use);
              gene and disease names only, no individual IDs
  diseases    MeSH IDs per disease, built from the disease words PubTator3 found,
              matched to the portal's disease names; printed for review
  candidates  ranked candidate papers per pool; animal-only papers dropped
  fetch       PubMed abstracts by PMID, 200 per request, at most 1 request per second
  index       portal eligibility checks (--workers N runs them in parallel), then up to
              25 papers per pool embedded and written to --chroma-dir (a separate
              folder; the live server locks its own). Embeds on the GPU when torch
              can see one: about 20 minutes for the full build on one RTX A5000.
              Also writes pool_manifest.json into --chroma-dir: every pool built,
              including empty ones (the admin page shows these as gaps).
  manifest    writes pool_manifest.json for an index built before the index stage
              wrote one, counting each pool's documents in --chroma-dir

Decisions this follows (17 Dec): Level 1 pools (a general pool per gene, plus a
disease pool where the gene is among that disease's summary genes); human genes
only (16 Dec); abstracts via batched PubMed requests; papers whose experiments
are only in animals are dropped. Papers carry no citation count (unknown, not 0).
Gene symbols of three characters or fewer are validated by the NCBI gene-ID
link instead of the live portal's LLM check (23 Dec).

Usage:
  python scripts/build_bulk_literature.py --work-dir ~/xprs_literature_bulk <stage> [options]
"""
from __future__ import annotations

import argparse
import gzip
import http.client
import json
import logging
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Iterator
from zoneinfo import ZoneInfo

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

logger = logging.getLogger("build_bulk_literature")

NCBI_FILES = {
    "Homo_sapiens.gene_info.gz": "https://ftp.ncbi.nlm.nih.gov/gene/DATA/GENE_INFO/Mammalia/Homo_sapiens.gene_info.gz",
    "gene2pubmed.gz": "https://ftp.ncbi.nlm.nih.gov/gene/DATA/gene2pubmed.gz",
    "gene2pubtator3.gz": "https://ftp.ncbi.nlm.nih.gov/pub/lu/PubTator3/gene2pubtator3.gz",
    "disease2pubtator3.gz": "https://ftp.ncbi.nlm.nih.gov/pub/lu/PubTator3/disease2pubtator3.gz",
    "relation2pubtator3.gz": "https://ftp.ncbi.nlm.nih.gov/pub/lu/PubTator3/relation2pubtator3.gz",
    "species2pubtator3.gz": "https://ftp.ncbi.nlm.nih.gov/pub/lu/PubTator3/species2pubtator3.gz",
}
USER_AGENT = "xprs-portal-literature-build"
EFETCH_URL = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi"
HUMAN_TAXID = "9606"

SUMMARY_GENES_PER_SIDE = 5      # summaries use the top 5 and bottom 5 genes
CANDIDATES_PER_POOL = 40        # papers fetched per pool, before the abstract check
CANDIDATE_PREFILTER = 120       # ranked papers kept per pool before the species filter
PAPERS_PER_POOL = 25            # matches EUROPE_PMC_GENERAL_LIMIT / _PRIMARY_LIMIT
PMIDS_PER_REQUEST = 200
SECONDS_BETWEEN_REQUESTS = 1.0
DAYTIME_REQUEST_LIMIT = 100     # NCBI asks large jobs to run outside US Eastern daytime

# Portal disease names that count as each disease when mapping PubTator3's
# disease concepts. Uterine cancer also takes endometrial cancer, the portal's
# separate name for the most common uterine cancer.
EXTRA_DISEASE_NAMES = {"uterine_cancer": {"endometrial cancer"}}

# Reviewed 17 Dec 2026 against PubTator3's wordings for each concept.
# Dropped: C565336 ("stage/grade 3 breast cancer" and BCAR3 gene text),
# C563898 (oligodontia-colorectal cancer syndrome), D006342 (post-MI
# complications). Added: D003327 (coronary heart disease; the portal's alias
# list lacks that wording) and D014594 (uterine cancer/tumour). Left out:
# D017202 (a third "ischemic heart disease", the rest acute ischaemic injury).
MESH_DROP = {"MESH:C565336", "MESH:C563898", "MESH:D006342"}
MESH_ADD = {"coronary_artery_disease": ["MESH:D003327"], "uterine_cancer": ["MESH:D014594"]}


# ----------------------------------------------------------------------------
# Small helpers
# ----------------------------------------------------------------------------

def open_text(path: Path) -> Iterator[str]:
    """Lines of a plain or gzipped text file."""
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8", errors="replace") as handle:
        yield from handle


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".part")
    tmp.write_text(json.dumps(payload, indent=1, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def split_ids(value: str) -> list[str]:
    """PubTator3 joins several concept IDs with ';' (and occasionally ',')."""
    return [part.strip() for part in re.split(r"[;,]", value or "") if part.strip() and part.strip() != "-"]


def us_daytime(now: datetime | None = None) -> bool:
    """Weekday 9:00-21:00 US Eastern, when NCBI asks large jobs to wait."""
    eastern = (now or datetime.now(timezone.utc)).astimezone(ZoneInfo("America/New_York"))
    return eastern.weekday() < 5 and 9 <= eastern.hour < 21


# ----------------------------------------------------------------------------
# Stage: download
# ----------------------------------------------------------------------------

def stage_download(work: Path, force: bool = False) -> None:
    ncbi = work / "ncbi"
    ncbi.mkdir(parents=True, exist_ok=True)
    manifest_path = work / "ncbi_manifest.json"
    manifest = read_json(manifest_path) if manifest_path.exists() else {}
    for name, url in NCBI_FILES.items():
        target = ncbi / name
        if target.exists() and not force:
            logger.info("have %s (%.0f MB)", name, target.stat().st_size / 1e6)
        else:
            logger.info("downloading %s", url)
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            tmp = target.with_suffix(target.suffix + ".part")
            with urllib.request.urlopen(request, timeout=120) as response, open(tmp, "wb") as out:
                while chunk := response.read(1 << 20):
                    out.write(chunk)
            tmp.replace(target)
        manifest[name] = {
            "url": url,
            "bytes": target.stat().st_size,
            "file_date": datetime.fromtimestamp(target.stat().st_mtime, timezone.utc).date().isoformat(),
        }
    write_json(manifest_path, manifest)


# ----------------------------------------------------------------------------
# Stage: pools
# ----------------------------------------------------------------------------

def summary_genes(top: Iterable[str], bottom: Iterable[str]) -> list[str]:
    """Gene symbols a summary looks up literature for; unannotated regions are skipped."""
    from text_utils import is_unannotated_region

    genes = []
    for gene in list(top) + list(bottom):
        symbol = re.sub(r"\*+$", "", str(gene or "").strip())
        if symbol and not is_unannotated_region(symbol) and not symbol.startswith("chr") and symbol not in genes:
            genes.append(symbol)
    return genes


def stage_pools(work: Path) -> None:
    """Level 1 pools for both cohorts. Saves no individual IDs."""
    from agents.gene_importance import GeneImportanceAgent, KPredictGeneImportanceAgent
    from disease_registry import DISEASE_REGISTRY
    from kpredict_access import kpredict_root
    from kpredict_data import _risk, available_diseases

    by_disease: dict[str, set[str]] = defaultdict(set)
    counts: dict[str, int] = {}

    # Public cohort: the diseases enabled for it.
    for slug, config in DISEASE_REGISTRY.items():
        if not config.enabled or not Path(config.gene_importance_csv).exists():
            continue
        agent = GeneImportanceAgent(csv_path=str(config.gene_importance_csv))
        people = [column for column in agent.data.columns[1:]]
        for pid in people:
            top, _ = agent.get_top_genes(pid, top_n=SUMMARY_GENES_PER_SIDE)
            bottom = agent.get_bottom_genes(pid, bottom_n=SUMMARY_GENES_PER_SIDE)
            by_disease[slug].update(summary_genes(top["Gene"], bottom["Gene"]))
        counts[f"public:{slug}"] = len(people)

    # K-PREDICT, when its data are available on this machine.
    root = kpredict_root()
    if root is not None:
        root = Path(root)
        for slug in available_diseases(root):
            agent = KPredictGeneImportanceAgent(root, slug)
            # Summaries exist only where the disease model applies.
            risk = _risk(str(root), slug)
            people = risk.loc[risk["applicable"].astype(bool), "individual_id"].astype(str).tolist()
            done = 0
            for pid in people:
                try:
                    top, _ = agent.get_top_genes(pid, top_n=SUMMARY_GENES_PER_SIDE)
                    bottom = agent.get_bottom_genes(pid, bottom_n=SUMMARY_GENES_PER_SIDE)
                except (ValueError, KeyError):
                    continue  # model not applicable to this individual
                by_disease[slug].update(summary_genes(top["Gene"], bottom["Gene"]))
                done += 1
            counts[f"kpredict:{slug}"] = done
            logger.info("kpredict %s: %d individuals, %d genes so far", slug, done, len(by_disease[slug]))

    genes = sorted(set().union(*by_disease.values())) if by_disease else []
    pools = [{"gene": gene, "disease": None} for gene in genes]
    pools += [{"gene": gene, "disease": slug} for slug in sorted(by_disease) for gene in sorted(by_disease[slug])]
    write_json(work / "build" / "pools.json", {
        "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "individuals_per_cohort_disease": counts,
        "genes": genes,
        "pools": pools,
    })
    logger.info("pools: %d genes, %d pools (%d disease pools)", len(genes), len(pools), len(pools) - len(genes))


# ----------------------------------------------------------------------------
# Gene and disease mapping
# ----------------------------------------------------------------------------

def gene_symbol_map(gene_info: Path) -> dict[str, str]:
    """Symbol -> human NCBI Gene ID. Official symbols first; a synonym only when it is unambiguous."""
    official: dict[str, str] = {}
    synonyms: dict[str, set[str]] = defaultdict(set)
    for line in open_text(gene_info):
        if line.startswith("#"):
            continue
        fields = line.rstrip("\n").split("\t")
        if len(fields) < 5 or fields[0] != HUMAN_TAXID:
            continue
        gene_id, symbol = fields[1], fields[2]
        official[symbol.upper()] = gene_id
        for synonym in fields[4].split("|"):
            if synonym and synonym != "-":
                synonyms[synonym.upper()].add(gene_id)
    mapping = dict(official)
    for synonym, ids in synonyms.items():
        if synonym not in mapping and len(ids) == 1:
            mapping[synonym] = next(iter(ids))
    return mapping


def disease_names() -> dict[str, set[str]]:
    """Disease slug -> portal disease names that count as it."""
    from disease_registry import DISEASE_REGISTRY

    return {
        slug: {config.primary_phenotype} | EXTRA_DISEASE_NAMES.get(slug, set())
        for slug, config in DISEASE_REGISTRY.items()
    }


def map_mesh_to_diseases(
    mentions_by_concept: dict[str, Counter],
    names: dict[str, set[str]],
    min_share: float = 0.5,
) -> dict[str, list[dict[str, Any]]]:
    """Assign PubTator3 disease concepts to portal diseases by the words used for them.

    `mentions_by_concept` holds, per concept ID, a count of the (lower-cased)
    words PubTator3 found. A concept goes to a disease when at least
    `min_share` of its counted words are portal names for that disease and
    for no other disease.
    """
    from phenotype_utils import infer_phenotypes_from_text

    assigned: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for concept, words in mentions_by_concept.items():
        total = sum(words.values())
        if not total:
            continue
        votes: Counter = Counter()
        for word, count in words.items():
            found = set(infer_phenotypes_from_text(word))
            matches = [slug for slug, accepted in names.items() if found & accepted]
            if len(matches) == 1:
                votes[matches[0]] += count
        if not votes:
            continue
        slug, count = votes.most_common(1)[0]
        if count / total >= min_share:
            assigned[slug].append({
                "concept": concept,
                "share": round(count / total, 3),
                "mentions": total,
                "top_words": [word for word, _ in words.most_common(5)],
            })
    for rows in assigned.values():
        rows.sort(key=lambda row: -row["mentions"])
    return dict(assigned)


def stage_diseases(work: Path, sample_per_concept: int = 2000) -> None:
    """Count the words PubTator3 used per disease concept, then map concepts to diseases."""
    path = work / "ncbi" / "disease2pubtator3.gz"
    mentions: dict[str, Counter] = defaultdict(Counter)
    seen: Counter = Counter()
    for line in open_text(path):
        fields = line.rstrip("\n").split("\t")
        if len(fields) < 4:
            continue
        for concept in split_ids(fields[2]):
            if seen[concept] >= sample_per_concept:
                continue  # enough rows seen for this concept
            seen[concept] += 1
            for word in fields[3].split("|"):
                word = word.strip().lower()
                if word:
                    mentions[concept][word] += 1
    assigned = apply_mesh_review(map_mesh_to_diseases(mentions, disease_names()))
    write_json(work / "build" / "disease_mesh.json", assigned)
    for slug in sorted(disease_names()):
        rows = assigned.get(slug, [])
        print(f"\n{slug}: {len(rows)} concepts")
        for row in rows[:12]:
            if row.get("added_by_review"):
                print(f"  {row['concept']:<16} added by review")
            else:
                print(f"  {row['concept']:<16} share {row['share']:.2f}  words: {', '.join(row['top_words'][:4])}")


def apply_mesh_review(assigned: dict[str, list[dict[str, Any]]]) -> dict[str, list[dict[str, Any]]]:
    """Apply the reviewed drops and additions (idempotent)."""
    reviewed = {slug: [row for row in rows if row["concept"] not in MESH_DROP] for slug, rows in assigned.items()}
    for slug, concepts in MESH_ADD.items():
        have = {row["concept"] for row in reviewed.setdefault(slug, [])}
        reviewed[slug] += [{"concept": c, "added_by_review": True} for c in concepts if c not in have]
    return reviewed


# ----------------------------------------------------------------------------
# Stage: candidates
# ----------------------------------------------------------------------------

@dataclass
class PubTatorIndex:
    """PMIDs per gene and per disease, restricted to the genes and diseases being built."""

    gene_papers: dict[str, set[int]]          # gene ID -> PMIDs (text-mined)
    curated_papers: dict[str, set[int]]       # gene ID -> PMIDs (gene2pubmed, human)
    disease_papers: dict[str, set[int]]       # disease slug -> PMIDs
    related: dict[tuple[str, str], set[int]]  # (gene ID, disease slug) -> PMIDs stating a relation
    named: dict[str, set[int]] = None         # gene ID -> PMIDs where PubTator3 matched the symbol itself


def load_pubtator_index(
    work: Path,
    gene_ids: set[str],
    concept_to_disease: dict[str, str],
    symbols_by_id: dict[str, set[str]] | None = None,
) -> PubTatorIndex:
    ncbi = work / "ncbi"
    gene_papers: dict[str, set[int]] = defaultdict(set)
    named: dict[str, set[int]] = defaultdict(set)
    symbols_by_id = symbols_by_id or {}
    for line in open_text(ncbi / "gene2pubtator3.gz"):
        fields = line.rstrip("\n").split("\t", 4)
        if len(fields) < 3 or not fields[0].isdigit():
            continue
        words = {w.strip().upper() for w in fields[3].split("|")} if len(fields) > 3 else set()
        for gene_id in split_ids(fields[2]):
            if gene_id in gene_ids:
                gene_papers[gene_id].add(int(fields[0]))
                if words & symbols_by_id.get(gene_id, set()):
                    named[gene_id].add(int(fields[0]))
    logger.info("gene2pubtator3: %d of %d genes have papers", len(gene_papers), len(gene_ids))

    curated: dict[str, set[int]] = defaultdict(set)
    for line in open_text(ncbi / "gene2pubmed.gz"):
        if line.startswith("#"):
            continue
        fields = line.rstrip("\n").split("\t")
        if len(fields) >= 3 and fields[0] == HUMAN_TAXID and fields[1] in gene_ids and fields[2].isdigit():
            curated[fields[1]].add(int(fields[2]))

    disease_papers: dict[str, set[int]] = defaultdict(set)
    for line in open_text(ncbi / "disease2pubtator3.gz"):
        fields = line.split("\t", 3)
        if len(fields) < 3 or not fields[0].isdigit():
            continue
        for concept in split_ids(fields[2]):
            slug = concept_to_disease.get(concept)
            if slug:
                disease_papers[slug].add(int(fields[0]))

    related: dict[tuple[str, str], set[int]] = defaultdict(set)
    for line in open_text(ncbi / "relation2pubtator3.gz"):
        fields = line.rstrip("\n").split("\t")
        if len(fields) < 4 or not fields[0].isdigit():
            continue
        ends = [parse_relation_end(value) for value in fields[2:4]]
        genes = [ident for kind, ident in ends if kind == "gene" and ident in gene_ids]
        diseases = [concept_to_disease.get(ident) for kind, ident in ends if kind == "disease"]
        for gene_id in genes:
            for slug in diseases:
                if slug:
                    related[(gene_id, slug)].add(int(fields[0]))
    return PubTatorIndex(dict(gene_papers), dict(curated), dict(disease_papers), dict(related), dict(named))


def parse_relation_end(value: str) -> tuple[str, str]:
    """'Gene|7157' -> ('gene', '7157'); 'Disease|MESH:D001943' -> ('disease', 'MESH:D001943')."""
    kind, _, ident = (value or "").partition("|")
    return kind.strip().lower(), ident.strip()


def rank_pool(
    papers: set[int],
    first: set[int] = frozenset(),
    second: set[int] = frozenset(),
    limit: int = CANDIDATE_PREFILTER,
    named: set[int] = frozenset(),
) -> list[int]:
    """Papers in `first`, then `second`, then the rest; newest (highest PMID) first in each tier.

    Papers in `named` (PubTator3 matched the gene symbol itself, not a full name
    or alias) come before all others: the portal keeps a paper only when its
    title or abstract contains the symbol.
    """
    def tier(pmid: int) -> int:
        return 0 if pmid in first else 1 if pmid in second else 2
    return sorted(papers, key=lambda pmid: (pmid not in named, tier(pmid), -pmid))[:limit]


def animal_only_papers(species_file: Path, pmids: set[int]) -> set[int]:
    """Papers whose species tags include a non-human species and never human."""
    species: dict[int, set[str]] = defaultdict(set)
    for line in open_text(species_file):
        fields = line.split("\t", 3)
        if len(fields) < 3:
            continue
        pmid = int(fields[0]) if fields[0].isdigit() else None
        if pmid in pmids:
            species[pmid].update(split_ids(fields[2]))
    return {pmid for pmid, taxa in species.items() if taxa and HUMAN_TAXID not in taxa}


def stage_candidates(work: Path) -> None:
    pools_doc = read_json(work / "build" / "pools.json")
    mesh = apply_mesh_review(read_json(work / "build" / "disease_mesh.json"))
    symbol_to_id = gene_symbol_map(work / "ncbi" / "Homo_sapiens.gene_info.gz")
    concept_to_disease = {row["concept"]: slug for slug, rows in mesh.items() for row in rows}

    gene_ids = {gene: symbol_to_id.get(gene.upper()) for gene in pools_doc["genes"]}
    unmapped = sorted(gene for gene, gid in gene_ids.items() if not gid)
    symbols_by_id: dict[str, set[str]] = defaultdict(set)
    for gene, gid in gene_ids.items():
        if gid:
            symbols_by_id[gid].add(gene.upper())
    index = load_pubtator_index(work, set(symbols_by_id), concept_to_disease, symbols_by_id)

    ranked: list[dict[str, Any]] = []
    for pool in pools_doc["pools"]:
        gene_id = gene_ids.get(pool["gene"])
        if not gene_id:
            continue
        curated = index.curated_papers.get(gene_id, set())
        named = index.named.get(gene_id, set())
        papers = index.gene_papers.get(gene_id, set()) | curated
        if pool["disease"]:
            papers = papers & index.disease_papers.get(pool["disease"], set())
            order = rank_pool(papers, index.related.get((gene_id, pool["disease"]), set()), curated, named=named)
        else:
            order = rank_pool(papers, curated, named=named)
        ranked.append({**pool, "gene_id": gene_id, "pmids": order})

    all_pmids = {pmid for pool in ranked for pmid in pool["pmids"]}
    animal = animal_only_papers(work / "ncbi" / "species2pubtator3.gz", all_pmids)
    for pool in ranked:
        pool["pmids"] = [pmid for pmid in pool["pmids"] if pmid not in animal][:CANDIDATES_PER_POOL]

    write_json(work / "build" / "candidates.json", {
        "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "unmapped_genes": unmapped,
        "animal_only_dropped": len(animal),
        "pools": ranked,
    })
    fetch = {pmid for pool in ranked for pmid in pool["pmids"]}
    empty = sum(1 for pool in ranked if not pool["pmids"])
    logger.info("candidates: %d pools, %d empty, %d unmapped genes, %d animal-only dropped, %d papers to fetch",
                len(ranked), empty, len(unmapped), len(animal), len(fetch))


# ----------------------------------------------------------------------------
# Stage: fetch
# ----------------------------------------------------------------------------

def stage_fetch(work: Path, max_requests: int | None = None, allow_daytime: bool = False) -> None:
    """Fetch PubMed records in batches; resumable.

    Only PMIDs never requested before are sent, so re-running after the
    candidate list changes fetches just the new papers. Requested PMIDs are
    kept in pubmed/requested.txt (rebuilt from the saved batches if missing).
    """
    candidates = read_json(work / "build" / "candidates.json")
    out_dir = work / "build" / "pubmed"
    out_dir.mkdir(parents=True, exist_ok=True)
    ledger = out_dir / "requested.txt"
    if not ledger.exists():
        done_ids = set()
        for path in out_dir.glob("batch_*.xml.gz"):
            done_ids.update(int(m) for m in re.findall(rb"<MedlineCitation[^>]*>\s*<PMID[^>]*>(\d+)</PMID>", gzip.decompress(path.read_bytes())))
        ledger.write_text("".join(f"{pmid}\n" for pmid in sorted(done_ids)))
    requested = {int(line) for line in ledger.read_text().split()}
    pmids = sorted({pmid for pool in candidates["pools"] for pmid in pool["pmids"]} - requested)
    batches = [pmids[i:i + PMIDS_PER_REQUEST] for i in range(0, len(pmids), PMIDS_PER_REQUEST)]
    first_number = 1 + max((int(path.name[6:11]) for path in out_dir.glob("batch_*.xml.gz")), default=-1)
    pending = [(first_number + n, batch) for n, batch in enumerate(batches)]
    limit = max_requests if max_requests is not None else len(pending)
    if us_daytime() and not allow_daytime:
        limit = min(limit, DAYTIME_REQUEST_LIMIT)
        logger.info("US Eastern daytime: at most %d requests this run", limit)
    api_key = os.getenv("NCBI_API_KEY", "").strip()
    logger.info("fetch: %d batches, %d pending, sending %d", len(batches), len(pending), min(limit, len(pending)))
    for sent, (n, batch) in enumerate(pending[:limit], 1):
        params = {"db": "pubmed", "retmode": "xml", "tool": "xprs_portal", "id": ",".join(map(str, batch))}
        if api_key:
            params["api_key"] = api_key
        data = urllib.parse.urlencode(params).encode()
        request = urllib.request.Request(EFETCH_URL, data=data, headers={"User-Agent": USER_AGENT})
        started = time.monotonic()
        for attempt in range(3):
            try:
                with urllib.request.urlopen(request, timeout=120) as response:
                    body = response.read()
                break
            except (OSError, http.client.HTTPException) as exc:
                # HTTPException covers responses NCBI cuts short (IncompleteRead), which
                # are not OSErrors; on 17 Dec one ended a run 102 batches early.
                logger.warning("batch %d attempt %d failed: %s", n, attempt + 1, exc)
                time.sleep(5 * (attempt + 1))
        else:
            logger.error("batch %d failed three times; stopping (re-run to resume)", n)
            raise SystemExit(1)
        with gzip.open(out_dir / f"batch_{n:05d}.xml.gz", "wb") as out:
            out.write(body)
        with open(ledger, "a") as handle:
            handle.write("".join(f"{pmid}\n" for pmid in batch))
        if sent % 25 == 0:
            logger.info("fetched %d/%d", sent, min(limit, len(pending)))
        time.sleep(max(0.0, SECONDS_BETWEEN_REQUESTS - (time.monotonic() - started)))


# ----------------------------------------------------------------------------
# Stage: index
# ----------------------------------------------------------------------------

def parse_pubmed_xml(xml_bytes: bytes) -> dict[int, dict[str, Any]]:
    """PubMed efetch XML -> {pmid: paper record in the portal's paper shape}."""
    records: dict[int, dict[str, Any]] = {}
    root = ET.fromstring(xml_bytes)
    for article in root.iter("PubmedArticle"):
        citation = article.find("MedlineCitation")
        if citation is None:
            continue
        pmid_text = (citation.findtext("PMID") or "").strip()
        if not pmid_text.isdigit():
            continue
        art = citation.find("Article")
        if art is None:
            continue
        title = "".join(art.find("ArticleTitle").itertext()).strip() if art.find("ArticleTitle") is not None else ""
        abstract_parts = []
        for node in art.findall("Abstract/AbstractText"):
            text = "".join(node.itertext()).strip()
            label = node.get("Label")
            if text:
                abstract_parts.append(f"{label}: {text}" if label else text)
        year = (art.findtext("Journal/JournalIssue/PubDate/Year")
                or (art.findtext("Journal/JournalIssue/PubDate/MedlineDate") or "")[:4])
        authors = []
        for author in art.findall("AuthorList/Author"):
            last, initials = author.findtext("LastName"), author.findtext("Initials")
            if last:
                authors.append(f"{last} {initials}".strip() if initials else last)
        ids = {node.get("IdType"): (node.text or "").strip()
               for node in article.findall("PubmedData/ArticleIdList/ArticleId")}
        pmid = int(pmid_text)
        pmcid = ids.get("pmc") or None
        records[pmid] = {
            "pmid": pmid_text,
            "pmcid": pmcid,
            "doi": ids.get("doi") or None,
            "title": title,
            "abstract": "\n".join(abstract_parts),
            "journal": (art.findtext("Journal/Title") or "").strip(),
            "year": int(year) if year.isdigit() else None,
            "authors": ", ".join(authors[:6]) + (", et al." if len(authors) > 6 else ""),
            "citationCount": None,  # not in the bulk files: unknown, never 0
            "url": f"https://pmc.ncbi.nlm.nih.gov/articles/{pmcid}/" if pmcid else f"https://pubmed.ncbi.nlm.nih.gov/{pmid_text}/",
            "provider_url": f"https://pubmed.ncbi.nlm.nih.gov/{pmid_text}/",
        }
    return records


def names_disease(paper: dict[str, Any], words: set[str]) -> bool:
    """Whether the title or abstract contains one of PubTator3's words for the disease."""
    text = f"{paper.get('title') or ''}\n{paper.get('abstract') or ''}".lower()
    return any(re.search(rf"(?<!\w){re.escape(word)}(?!\w)", text) for word in words if len(word) >= 3)


def disease_words(work: Path, pmids: set[int], concept_to_disease: dict[str, str]) -> dict[tuple[int, str], set[str]]:
    """(PMID, disease slug) -> the words PubTator3 recorded for that disease in that paper."""
    words: dict[tuple[int, str], set[str]] = defaultdict(set)
    for line in open_text(work / "ncbi" / "disease2pubtator3.gz"):
        fields = line.rstrip("\n").split("\t")
        if len(fields) < 4 or not fields[0].isdigit() or int(fields[0]) not in pmids:
            continue
        for concept in split_ids(fields[2]):
            slug = concept_to_disease.get(concept)
            if slug:
                words[(int(fields[0]), slug)].update(w.strip().lower() for w in fields[3].split("|") if w.strip())
    return words


def accept_linked_short_symbol(paper: dict[str, Any], gene: str) -> bool:
    """Validate a short gene symbol through the NCBI gene-ID link (decided 23 Dec 2026).

    The portal treats symbols of three characters or fewer (MYC, LPA, ATM) as
    possible acronyms: when an abstract names only the symbol, the live portal
    asks an LLM whether it means the gene. Every bulk candidate is already linked
    to this gene's NCBI Gene ID, by PubTator3's normaliser or by gene2pubmed
    curation, which is that disambiguation. So a rejected short-symbol paper is
    accepted when the symbol itself appears in its title or abstract.
    """
    from reference_utils import gene_identity_profile, text_mentions_gene

    profile = gene_identity_profile(gene)
    if not profile["requires_semantic_validation"] or paper.get("gene_identity_validated"):
        return False
    text = f"{paper.get('title') or ''}\n{paper.get('abstract') or ''}"
    if not text_mentions_gene(text, gene):
        return False
    paper["extracted_genes"] = [profile["symbol"]]
    paper["gene_identity_validated"] = True
    paper["gene_identity_method"] = "ncbi_gene_id_link"
    paper["entity_extraction_complete"] = True  # papers_to_docs keeps this result
    return True


def select_pool_papers(
    pool: dict[str, Any],
    papers: dict[int, dict[str, Any]],
    words: dict[tuple[int, str], set[str]],
    limit: int = PAPERS_PER_POOL,
) -> list[dict[str, Any]]:
    """Candidates in rank order that pass the portal's eligibility check (and name the disease).

    Each candidate first goes through the portal's metadata step for this pool's
    gene (it records which gene symbols the title and abstract name), as
    EuropePMCAgent.papers_to_docs does before its own check.
    """
    from reference_utils import ReferenceMetadataExtractor, literature_paper_is_eligible

    extractor = ReferenceMetadataExtractor(use_llm=False)
    chosen = []
    for pmid in pool["pmids"]:
        if pmid not in papers:
            continue
        enriched, _ = extractor.enrich_papers([dict(papers[pmid])], seed_gene=pool["gene"])
        paper = enriched[0] if enriched else None
        if paper:
            accept_linked_short_symbol(paper, pool["gene"])
        if not paper or not literature_paper_is_eligible(paper, pool["gene"]):
            continue
        if pool["disease"] and not names_disease(paper, words.get((pmid, pool["disease"]), set())):
            continue
        chosen.append(paper)
        if len(chosen) >= limit:
            break
    return chosen


_SELECTION_INPUTS: dict[str, Any] = {}


def _select_in_worker(pool: dict[str, Any]) -> list[dict[str, Any]]:
    return select_pool_papers(pool, _SELECTION_INPUTS["papers"], _SELECTION_INPUTS["words"])


def _quiet_paper_check_logs() -> None:
    # The portal logs one line per checked paper; at this scale that is noise and time.
    logging.getLogger("reference_utils").setLevel(logging.WARNING)


def select_all_pools(
    pools: list[dict[str, Any]],
    papers: dict[int, dict[str, Any]],
    words: dict[tuple[int, str], set[str]],
    workers: int = 1,
) -> list[list[dict[str, Any]]]:
    """select_pool_papers for every pool, in pool order, optionally in worker processes.

    Workers are forked so they share the loaded abstracts instead of copying
    them; results come back in the same order as a serial run.
    """
    _quiet_paper_check_logs()
    if workers <= 1:
        return [select_pool_papers(pool, papers, words) for pool in pools]
    import multiprocessing

    _SELECTION_INPUTS.update(papers=papers, words=words)
    try:
        with multiprocessing.get_context("fork").Pool(workers, initializer=_quiet_paper_check_logs) as runner:
            return runner.map(_select_in_worker, pools, chunksize=8)
    finally:
        _SELECTION_INPUTS.clear()


def write_pool_manifest(work: Path, chroma_dir: Path, rows: list[dict[str, Any]], built: str) -> None:
    """Record every pool in the index, empty ones included, next to the Chroma files.

    `rows`: gene, gene_id, disease (slug or None), phenotype (the pool's phenotype string or None)
    and documents (number written).
    """
    from literature_index import POOL_MANIFEST_NAME

    ncbi = read_json(work / "ncbi_manifest.json") if (work / "ncbi_manifest.json").is_file() else {}
    write_json(chroma_dir / POOL_MANIFEST_NAME, {
        "source": "pubmed_bulk",
        "pubtator_release": (ncbi.get("gene2pubtator3.gz") or {}).get("file_date"),
        "built": built,
        "pools": rows,
    })


def stage_manifest(work: Path, chroma_dir: Path) -> None:
    """Write pool_manifest.json for an existing index from candidates.json and the index contents."""

    import chromadb
    from chromadb.config import Settings

    from agents.rag import CHROMA_COLLECTION
    from disease_registry import DISEASE_REGISTRY

    collection = chromadb.PersistentClient(path=str(chroma_dir), settings=Settings(anonymized_telemetry=False)) \
        .get_collection(CHROMA_COLLECTION)
    metadatas = collection.get(where={"source": "pubmed_bulk"}, include=["metadatas"])["metadatas"]
    counts = Counter((m.get("gene"), m.get("phenotype") if m.get("pool_type") == "phenotype" else None) for m in metadatas)
    rows = []
    for pool in read_json(work / "build" / "candidates.json")["pools"]:
        phenotype = DISEASE_REGISTRY[pool["disease"]].primary_phenotype if pool["disease"] else None
        rows.append({"gene": pool["gene"], "gene_id": pool["gene_id"], "disease": pool["disease"],
                     "phenotype": phenotype, "documents": counts.get((pool["gene"], phenotype), 0)})
    report_path = work / "build" / "index_report.json"
    built = read_json(report_path).get("finished") if report_path.is_file() else None
    write_pool_manifest(work, chroma_dir, rows, built)
    logger.info("manifest: %d pools, %d empty, %d documents", len(rows),
                sum(1 for r in rows if not r["documents"]), sum(r["documents"] for r in rows))


def stage_index(work: Path, chroma_dir: Path, limit_pools: int | None = None, workers: int = 1) -> None:
    from agents.europe_pmc import EuropePMCAgent
    import numpy as np

    from agents.rag import CHROMA_COLLECTION, EMB_MODEL_NAME, RAGAgent
    from disease_registry import DISEASE_REGISTRY

    class PubMedBulkDocs(EuropePMCAgent):
        """Builds the portal's literature documents, labelled with their real source."""
        source_name = "pubmed_bulk"

    candidates = read_json(work / "build" / "candidates.json")
    mesh = apply_mesh_review(read_json(work / "build" / "disease_mesh.json"))
    concept_to_disease = {row["concept"]: slug for slug, rows in mesh.items() for row in rows}
    papers: dict[int, dict[str, Any]] = {}
    for path in sorted((work / "build" / "pubmed").glob("batch_*.xml.gz")):
        papers.update(parse_pubmed_xml(gzip.decompress(path.read_bytes())))
    pools = candidates["pools"][:limit_pools] if limit_pools else candidates["pools"]
    words = disease_words(work, {pmid for pool in pools if pool["disease"] for pmid in pool["pmids"]}, concept_to_disease)
    logger.info("index: %d fetched papers, %d pools", len(papers), len(pools))

    started = time.monotonic()
    selections = select_all_pools(pools, papers, words, workers=workers)
    logger.info("selection: %d pools in %.0f s with %d worker(s)", len(pools), time.monotonic() - started, workers)

    rag = RAGAgent(emb_model_name=EMB_MODEL_NAME, chroma_dir=str(chroma_dir),
                   collection_name=CHROMA_COLLECTION, reranker_enabled=False)
    # SentenceTransformer picks the GPU when torch can see one (full precision, as the live server).
    logger.info("embedding device: %s", rag._emb_model.device)
    builder = PubMedBulkDocs(cache_dir=None)
    report = {"pools": 0, "empty": 0, "documents": 0, "embedded": 0,
              "started": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    batch: list[dict[str, Any]] = []
    manifest_rows: list[dict[str, Any]] = []
    embeddings: dict[str, Any] = {}  # text -> vector; a paper in several pools is embedded once

    def write(docs: list[dict[str, Any]]) -> None:
        new_texts = list(dict.fromkeys(d["text"] for d in docs if d["text"] not in embeddings))
        if new_texts:
            # float32 arrays: ~4 KB per paper instead of ~33 KB as Python lists
            embeddings.update((t, np.asarray(v, dtype=np.float32)) for t, v in zip(new_texts, rag.embed(new_texts)))
            report["embedded"] += len(new_texts)
        rag._collection.upsert(ids=[d["id"] for d in docs], documents=[d["text"] for d in docs],
                               metadatas=[d["meta"] for d in docs],
                               embeddings=[embeddings[d["text"]].tolist() for d in docs])

    for n, (pool, chosen) in enumerate(zip(pools, selections), 1):
        phenotype = DISEASE_REGISTRY[pool["disease"]].primary_phenotype if pool["disease"] else None
        docs = builder.papers_to_docs(pool["gene"], chosen, pool_type="phenotype" if phenotype else "general",
                                      phenotype=phenotype)
        for doc in docs:
            doc["meta"]["search_query"] = f"NCBI bulk files: gene {pool['gene_id']}" + (f", {pool['disease']}" if phenotype else "")
        manifest_rows.append({"gene": pool["gene"], "gene_id": pool["gene_id"], "disease": pool["disease"],
                              "phenotype": phenotype, "documents": len(docs)})
        report["pools"] += 1
        report["empty"] += not docs
        report["documents"] += len(docs)
        batch.extend(docs)
        if len(batch) >= 256:
            write(batch)
            batch = []
        if n % 250 == 0:
            logger.info("indexed %d/%d pools, %d documents", n, len(pools), report["documents"])
    if batch:
        write(batch)
    report["finished"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    write_json(work / "build" / "index_report.json", report)
    write_pool_manifest(work, chroma_dir, manifest_rows, report["finished"])
    logger.info("index done: %s", report)


# ----------------------------------------------------------------------------

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--work-dir", type=Path, required=True, help="Holds ncbi/ downloads and build/ outputs")
    sub = parser.add_subparsers(dest="stage", required=True)
    download = sub.add_parser("download")
    download.add_argument("--force", action="store_true")
    sub.add_parser("pools")
    sub.add_parser("diseases")
    sub.add_parser("candidates")
    fetch = sub.add_parser("fetch")
    fetch.add_argument("--max-requests", type=int)
    fetch.add_argument("--allow-daytime", action="store_true", help="Skip the US daytime request limit")
    index = sub.add_parser("index")
    index.add_argument("--chroma-dir", type=Path, required=True, help="A new folder, not the live server's")
    index.add_argument("--limit-pools", type=int, help="Index only the first N pools (for a trial)")
    index.add_argument("--workers", type=int, default=1, help="Processes for the paper checks (forked)")
    manifest = sub.add_parser("manifest")
    manifest.add_argument("--chroma-dir", type=Path, required=True, help="An index built by the index stage")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    work = args.work_dir.expanduser()
    if args.stage == "download":
        stage_download(work, force=args.force)
    elif args.stage == "pools":
        stage_pools(work)
    elif args.stage == "diseases":
        stage_diseases(work)
    elif args.stage == "candidates":
        stage_candidates(work)
    elif args.stage == "fetch":
        stage_fetch(work, max_requests=args.max_requests, allow_daytime=args.allow_daytime)
    elif args.stage == "index":
        stage_index(work, args.chroma_dir.expanduser(), limit_pools=args.limit_pools, workers=args.workers)
    elif args.stage == "manifest":
        stage_manifest(work, args.chroma_dir.expanduser())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
