"""Answers to questions that name two or more of an individual's diseases.

Decided 2026-12-16 (phase 2 of the individual-centred chat):
- Only diseases the question names, and only once each has a summary in the
  conversation. The answer builds on those summaries; nothing is gathered
  silently for a disease the reader has not seen summarised.
- Shared biology only. Each disease's PRS comes from its own model, so the
  answer may discuss genes that appear in more than one disease's report,
  shared pathways and literature linking the diseases, but never compares,
  ranks or combines risk across diseases.
- The shared-gene list is computed here from the summaries' gene tables
  (symbols and direction only, no contribution values), not by the model.
- Revised 2026-12-17 after the first real answer: the portal writes a
  side-by-side of each disease's report genes at the top of the answer; the
  model states the separate-models caveat once, cites every literature
  statement, and does not present broad cancer hallmarks as shared biology.
- Revised 2026-12-17 (after the lab meeting): combined answers also get the
  individual's rare-variant findings (gene level, as single-disease follow-ups
  do) and continuous-trait PRS percentiles, each a separate line of evidence.
"""

from __future__ import annotations

import logging
import re
from contextlib import nullcontext
from dataclasses import dataclass
from typing import Any, Callable, Optional

from agents.evidence_assembly import PRIMARY_INTENT
from agents.explanation import (
    SAFETY_RULES,
    TRAIT_PRS_RULES,
    TRAIT_PRS_UNAVAILABLE,
    ExplanationAgent,
    rare_findings_rules,
)
from reference_utils import (
    extract_publication_id,
    merge_references_preserve_numbers,
    normalize_citations,
)
from text_utils import emit_progress, infer_output_language, normalize_output_language, ui_label

logger = logging.getLogger(__name__)

MAX_DISEASES = 3
MAX_LITERATURE_GENES = 4
SIDE_BY_SIDE_GENES = 5  # per direction, per disease
PAPERS_PER_GENE_AND_DISEASE = 3
TURN_TYPES_DECLINED = {"off_domain_request", "medical_advice_seeking"}

CROSS_DISEASE_RULES = (
    "Rules for questions that combine diseases — these are non-negotiable:\n"
    "- Each disease's PRS comes from a separate model with its own reference distribution. Never compare, "
    "rank or combine risk across diseases: do not say that one disease's risk, score or percentile is higher, "
    "lower, more important or more concerning than another's, and do not add them up.\n"
    "- State that the scores come from separate models and cannot be compared once, in one short sentence. "
    "Do not repeat this caveat or add further disclaimers that the results are not linked.\n"
    "- The reader already sees a portal-written list of each disease's report genes above your answer. Do not "
    "repeat those lists or say again whether genes are shared; start from what the literature adds.\n"
    "- Discuss only shared biology: genes listed under 'Genes in more than one disease's report', biological "
    "pathways that connect the diseases, and literature that links them. Say which disease each statement is "
    "about.\n"
    "- Do not present broad cancer or cell-biology hallmarks (proliferation, migration, invasion, apoptosis, "
    "inflammation, cell cycle, metastasis and the like) as a connection: they appear in research on almost every "
    "disease gene. Mention a pathway only when a cited paper connects it to the specific genes or diseases.\n"
    "- Every statement about research findings must cite at least one paper as [n]. Leave out anything you "
    "cannot cite.\n"
    "- If no gene appears in more than one report and no cited paper connects the diseases, say in one sentence "
    "that the retrieved literature does not connect them, and stop.\n"
    "- A gene can raise the score for one disease and lower it for another; describe each direction as it is "
    "listed, without interpreting it as overall benefit or harm.\n"
    "- A rare-variant finding in a gene linked to more than one of these diseases' panels is shared biology too; "
    "say which panels it is listed for."
)

RARE_FINDINGS_UNAVAILABLE = (
    "Rare-variant findings are not available to you. Never state or imply that this individual has, or does not "
    "have, any rare or pathogenic variant; say that this chat cannot see those findings if asked.\n"
)


@dataclass
class DiseaseContext:
    """One named disease: its summary block and the agent built for it."""

    slug: str
    display_name: str
    agent: ExplanationAgent
    block: dict[str, Any]

    def report_genes(self) -> dict[str, list[str]]:
        """Gene symbols in the summary's two tables, in table order."""
        payload = self.block.get("report_payload") or {}
        genes: dict[str, list[str]] = {}
        for key, direction in (("top_genes", "raises"), ("bottom_genes", "lowers")):
            symbols = [str(g).strip() for g in ((payload.get(key) or {}).get("selected_genes") or [])]
            genes[direction] = [g for g in symbols if g]
        return genes

    def background(self) -> str:
        """The summary context the follow-up path would send for this disease."""
        if self.agent.minimize_sensitive_context:
            return str(self.block.get("model_safe_context") or "").strip()
        return str(self.block.get("detailed_summary") or "").strip()


def shared_report_genes(contexts: list[DiseaseContext]) -> list[dict[str, Any]]:
    """Genes listed in the summary tables of two or more of the diseases.

    Returns rows like {"gene": "TCF7L2", "directions": {"type2_diabetes": "raises", ...}},
    ordered by the number of diseases (most first), then by first appearance.
    """
    seen: dict[str, dict[str, str]] = {}
    order: list[str] = []
    for context in contexts:
        for direction, genes in context.report_genes().items():
            for gene in genes:
                if gene not in seen:
                    seen[gene] = {}
                    order.append(gene)
                seen[gene].setdefault(context.slug, direction)
    shared = [gene for gene in order if len(seen[gene]) >= 2]
    shared.sort(key=lambda gene: -len(seen[gene]))
    return [{"gene": gene, "directions": seen[gene]} for gene in shared]


def shared_genes_text(shared: list[dict[str, Any]], names: dict[str, str]) -> str:
    if not shared:
        return "(None: no gene appears in more than one of these diseases' report tables.)"
    lines = []
    for row in shared:
        parts = [
            f"among the largest {'risk-increasing' if direction == 'raises' else 'risk-lowering'} "
            f"contributions for {names[slug]}"
            for slug, direction in row["directions"].items()
        ]
        lines.append(f"- {row['gene']}: " + "; ".join(parts))
    return "\n".join(lines)


def side_by_side_text(contexts: list[DiseaseContext], shared: list[dict[str, Any]], language: str) -> str:
    """Portal-written list of each disease's report genes, shown above the model's answer.

    Gene symbols only, as in the summaries' tables; no contribution values.
    """
    korean = language == "ko"
    lines = ["**각 질환 보고서의 주요 유전자**" if korean else "**Main genes in each report**"]
    for context in contexts:
        genes = context.report_genes()
        parts = []
        for direction in ("raises", "lowers"):
            symbols = genes.get(direction) or []
            if not symbols:
                continue
            shown = ", ".join(symbols[:SIDE_BY_SIDE_GENES])
            if korean:
                parts.append(f"{'위험 증가' if direction == 'raises' else '위험 감소'}: {shown}")
            else:
                parts.append(f"{'raise' if direction == 'raises' else 'lower'} the score: {shown}")
        lines.append(f"- {context.display_name}: " + ("; ".join(parts) or ("유전자 정보 없음" if korean else "no genes listed")))
    if shared:
        listed = ", ".join(row["gene"] for row in shared)
        lines.append(f"\n여러 질환 보고서에 함께 나오는 유전자: {listed}" if korean
                     else f"\nIn more than one report: {listed}")
    else:
        lines.append("\n두 보고서에 공통으로 나오는 유전자는 없습니다." if korean and len(contexts) == 2
                     else "\n여러 보고서에 공통으로 나오는 유전자는 없습니다." if korean
                     else "\nNo gene appears in more than one of these reports.")
    return "\n".join(lines)


def literature_genes(contexts: list[DiseaseContext], shared: list[dict[str, Any]]) -> list[str]:
    """Shared genes first; otherwise each disease's top risk-increasing gene."""
    genes = [row["gene"] for row in shared][:MAX_LITERATURE_GENES]
    for context in contexts:
        if len(genes) >= MAX_LITERATURE_GENES:
            break
        top = context.report_genes().get("raises") or []
        if top and top[0] not in genes:
            genes.append(top[0])
    return genes


def answer_cross_disease(
    *,
    pid: str,
    question: str,
    contexts: list[DiseaseContext],
    existing_references: list[dict[str, Any]] | None,
    language: str = "en",
    progress_callback: Optional[Callable[[str], None]] = None,
    rerank: bool | None = None,
) -> dict[str, Any]:
    """Answer a question about several of the individual's diseases.

    `contexts[0]` is the selected disease; its agent drafts the answer. Returns
    the same keys as `ExplanationAgent.answer_followup`, plus "Cited By Disease"
    (disease slug -> conversation-wide reference numbers cited for it).
    """
    primary = contexts[0].agent
    language = infer_output_language(question, fallback=normalize_output_language(language))
    unchanged = {
        "References": existing_references or [],
        "Discussed Genes": [],
        "Cited By Disease": {},
        "Store In History": False,
    }

    if primary.conversation_agent is not None:
        from agents.conversation import ConversationState

        resolution = primary.conversation_agent.resolve_turn(
            question=question, state=ConversationState.from_session({}), available_genes=[],
        )
        turn_type = (resolution.get("turn_type") or "").strip()
        if turn_type == "off_domain_request":
            return {**unchanged, "Generated Answer": ui_label(language, "off_domain_decline")}
        if turn_type == "medical_advice_seeking":
            return {**unchanged, "Generated Answer": ui_label(language, "medical_advice_decline")}

    names = {context.slug: context.display_name for context in contexts}
    emit_progress(progress_callback, f"Comparing the report genes of {', '.join(names.values())}")
    shared = shared_report_genes(contexts)
    genes = literature_genes(contexts, shared)

    candidate_refs: list[dict[str, Any]] = []
    evidence_lines: list[str] = []
    for context in contexts:
        evidence = context.agent.evidence_agent
        batch = (
            evidence.interactive_request_batch(progress_callback)
            if genes and hasattr(evidence, "interactive_request_batch")
            else nullcontext()
        )
        with batch:
            for gene in genes:
                chunks, refs, _ = evidence.retrieve_gene_context_for_question(
                    gene,
                    question,
                    top_k=PAPERS_PER_GENE_AND_DISEASE,
                    requested_phenotypes=[context.agent.primary_phenotype],
                    disease_intent=PRIMARY_INTENT,
                    progress_callback=progress_callback,
                    rerank=rerank,
                )
                for chunk, ref in zip(chunks, refs):
                    paper_id = extract_publication_id(ref)
                    if not paper_id:
                        continue
                    n = len(candidate_refs) + 1
                    evidence_lines.append(f"[{n}] [{gene} · {context.display_name}] {chunk}")
                    candidate_refs.append({
                        "n": n,
                        "title": (ref.get("title") or "Untitled").strip(),
                        "gene": (ref.get("gene") or gene).strip(),
                        "phenotype": context.agent.primary_phenotype,
                        "source": (ref.get("source") or "").strip(),
                        "paperId": paper_id,
                        "url": (ref.get("url") or "").strip() or None,
                        "pmid": (ref.get("pmid") or "").strip() or None,
                        "pmcid": (ref.get("pmcid") or "").strip() or None,
                        "doi": (ref.get("doi") or "").strip() or None,
                        "journal": (ref.get("journal") or "").strip() or None,
                        "year": ref.get("year"),
                        "authors": ref.get("authors"),
                        "citationCount": ref.get("citationCount"),
                        "disease_match": ref.get("disease_match"),
                        "source_pool": ref.get("source_pool"),
                        "reranker_score": ref.get("reranker_score"),
                        "cross_disease_slug": context.slug,
                    })

    # Rare findings and trait PRS (K-PREDICT), through the selected disease's
    # agent: its rare-findings list names the other panels each gene is on.
    rare_data = primary._rare_findings_data(pid) if getattr(primary, "rare_findings_provider", None) else None
    rare_text = primary._rare_findings_model_text(rare_data) if rare_data is not None else ""
    trait_text = primary._trait_profile_text(pid) if getattr(primary, "trait_profile_provider", None) else ""
    extra_rules = (rare_findings_rules(False) if rare_text else RARE_FINDINGS_UNAVAILABLE) + (
        TRAIT_PRS_RULES if trait_text else TRAIT_PRS_UNAVAILABLE
    )

    output_language = "Korean" if language == "ko" else "English"
    backgrounds = "\n\n".join(
        f"### {context.display_name}\n{context.background() or '(No summary text.)'}" for context in contexts
    )
    reference_index = "\n".join(
        f"[{ref['n']}] {ref['title']} ({ref['gene']} • {names[ref['cross_disease_slug']]})" for ref in candidate_refs
    ) or "(No references available.)"
    n_max = len(candidate_refs)
    emit_progress(progress_callback, f"Drafting an answer across {len(contexts)} diseases with {primary.llm.model}")
    try:
        raw = primary.llm.chat(
            [
                {"role": "system", "content": "You are a biomedical assistant answering a question that combines diseases. Output JSON only."},
                {
                    "role": "user",
                    "content": (
                        "Return JSON with one key: answer.\n"
                        "Answer using only the summaries, the shared-gene list and the evidence below. "
                        "Cite literature only as [n] with n in the valid range; do not invent citations. "
                        "Do not include raw URLs. Keep it to one or two short paragraphs.\n"
                        f"Output language: {output_language}. If Korean, use consistent formal 존댓말.\n"
                        "Refer to the person as 'this individual'. Never mention internal inputs such as "
                        "'the summaries below' or 'the evidence context'.\n\n"
                        f"{CROSS_DISEASE_RULES}\n\n{extra_rules}\n{SAFETY_RULES}\n\n"
                        f"Diseases in this question: {', '.join(names.values())}\n"
                        f"Largest valid reference number: {n_max}\n\n"
                        f"Summary of each disease for this individual:\n{backgrounds}\n\n"
                        f"Genes in more than one disease's report:\n{shared_genes_text(shared, names)}\n\n"
                        + (f"Rare-variant findings:\n{rare_text}\n\n" if rare_text else "")
                        + (f"Continuous-trait PRS:\n{trait_text}\n\n" if trait_text else "")
                        + "Evidence context:\n" + ("\n".join(evidence_lines) or "(No evidence context available.)") + "\n\n"
                        f"Reference index:\n{reference_index}\n\n"
                        f"Question: {question}"
                    ),
                },
            ],
            timeout=primary.FOLLOWUP_TIMEOUT,
        )
        answer = ExplanationAgent._extract_json_object(raw).get("answer", "").strip()
    except Exception:
        logger.exception("[CROSS_DISEASE] answer generation failed for model=%s", primary.llm.model)
        answer = ""

    if not answer:
        return {**unchanged, "Generated Answer": ui_label(language, "followup_failed")}

    answer = normalize_citations(answer)
    answer = re.sub(r"\[(\d+)\]", lambda m: m.group(0) if 1 <= int(m.group(1)) <= n_max else "", answer)
    cited = {int(x) for x in re.findall(r"\[(\d+)\]", answer)}
    cited_refs = [ref for ref in candidate_refs if ref["n"] in cited]
    merged, number_map = merge_references_preserve_numbers(existing_references, cited_refs)
    answer = ExplanationAgent._remap_citations(answer, number_map)
    # Prepended after citation handling: the portal text has no [n] markers.
    answer = f"{side_by_side_text(contexts, shared, language)}\n\n{answer}"

    cited_by_disease: dict[str, set[int]] = {}
    for ref in cited_refs:
        canonical = number_map.get(ref["n"])
        if canonical is not None:
            cited_by_disease.setdefault(ref["cross_disease_slug"], set()).add(canonical)
    for ref in merged:
        ref.pop("cross_disease_slug", None)

    logger.info(
        "[CROSS_DISEASE] diseases=%s shared_genes=%s literature_genes=%s candidates=%s cited=%s",
        list(names), [row["gene"] for row in shared], genes, n_max, len(cited_refs),
    )
    return {
        "Generated Answer": answer,
        "References": merged,
        "Discussed Genes": genes,
        "Cited By Disease": cited_by_disease,
        "Store In History": True,
    }
