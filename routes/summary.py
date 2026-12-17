from __future__ import annotations

import logging
import threading
import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, HTTPException, Request

import config
from disease_registry import enabled_disease_config, get_disease_config
from runtime_agents import get_expl_agent
from schemas import (
    SummaryPreviewResponse,
    SummaryRequest,
    SummaryResponse,
    TaskStartResponse,
)
from cohort_registry import get_cohort_config
from kpredict_access import require_kpredict_access
from kpredict_data import available_diseases
from agents.explanation import ExplanationAgent
from reference_utils import merge_references_preserve_numbers
from session_logs import (
    empty_conversation_state,
    load_session_log,
    maybe_save_session_log,
    tag_reference_diseases,
)
from task_manager import create_task_once, fail_task, finish_task, push_task_event

router = APIRouter()


def _authorize_cohort(req: SummaryRequest, request: Request):
    try:
        cohort = get_cohort_config(req.cohort)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if cohort.slug == "kpredict":
        root = require_kpredict_access(request)
        if req.disease not in available_diseases(root):
            raise HTTPException(status_code=404, detail="Disease data not found")
        return cohort, root
    return cohort, None


def _disease_config(req: SummaryRequest):
    cohort = get_cohort_config(req.cohort)
    if cohort.slug == "kpredict":
        return get_disease_config(req.disease)
    return enabled_disease_config(req.disease)


def _validate_generation_model(model: str | None) -> None:
    if model and model not in config.GENERATION_MODEL_IDS:
        raise HTTPException(status_code=400, detail=f"Unsupported generation model: {model}")


def _conversation_for(req: SummaryRequest, cohort: str) -> tuple[str, dict[str, Any]]:
    """The individual's conversation to add this summary to, or a new one.

    A session id from another cohort is never reused; the session store is
    keyed by individual, so another individual's id cannot be loaded here.
    """
    if req.session_id:
        session = load_session_log(req.individual_id, req.session_id)
        if session.get("cohort") in (None, cohort):
            return req.session_id, session
    session_id = str(uuid.uuid4())
    return session_id, load_session_log(req.individual_id, session_id)


def run_summary_request(req: SummaryRequest, progress_callback=None, data_root=None) -> dict[str, Any]:
    disease_config = _disease_config(req)
    cohort = get_cohort_config(req.cohort)
    expl_agent = get_expl_agent(
        req.model,
        cohort=cohort.slug,
        disease=disease_config.slug,
        data_root=data_root,
    )
    result = expl_agent.build_explanation(
        pid=req.individual_id,
        evaluate=False,
        gene_count=req.gene_count,
        language=req.language or "en",
        progress_callback=progress_callback,
        rerank=req.rerank,
    )

    session_id, session = _conversation_for(req, cohort.slug)
    model = req.model or config.DEFAULT_GENERATION_MODEL
    summary_references = result.get("References", [])
    # The summary numbers its citations from 1. In an existing conversation,
    # papers already cited keep their number and new ones continue after the
    # highest, so the citations in the text are renumbered to match.
    references, number_map = merge_references_preserve_numbers(
        session.get("references") or [],
        summary_references,
    )
    simple_summary = ExplanationAgent._remap_citations(result.get("Simple Explanation", ""), number_map)
    tag_reference_diseases(references, set(number_map.values()), disease_config.slug)

    session["cohort"] = cohort.slug
    session["language"] = req.language or "en"
    session["generation_model"] = model
    session["references"] = references
    session.setdefault("diseases", {})[disease_config.slug] = {
        "disease_display_name": disease_config.display_name,
        "gene_count": req.gene_count,
        "gene_count_used": result.get("Gene Count Used"),
        "generation_model": model,
        "language": req.language or "en",
        "simple_summary": result.get("Simple Explanation", ""),
        "detailed_summary": result.get("Detailed Explanation", result.get("Generated Explanation", "")),
        # Follow-ups reuse the context built here, so they retrieve only the
        # genes they discuss instead of rebuilding every gene section.
        "rag_context_compact": result.get("RAG Context Compact", ""),
        "model_safe_context": result.get("Model Safe Context", ""),
        "report_payload": result.get("Report Payload", {}),
        # The summary's own numbering, which its model context uses.
        "summary_references": summary_references,
        "conversation_state": {
            **empty_conversation_state(),
            "active_genes": result.get("Discussed Genes", []),
        },
        "source_path": result.get("Source Path"),
        "threshold_used": None,
        "timings": result.get("Timings", {}),
        "reranker": config.RERANKER_ENABLED if req.rerank is None else req.rerank,
    }
    session["messages"].append({
        "role": "assistant",
        "type": "summary",
        "disease": disease_config.slug,
        "model": model,
        "timestamp": datetime.now().isoformat(),
        "content": simple_summary,
    })
    maybe_save_session_log(
        req.individual_id,
        session_id,
        session,
        force_ephemeral=cohort.slug == "kpredict",
    )
    return {
        "summary": simple_summary,
        "simple_summary": simple_summary,
        "detailed_summary": result.get("Detailed Explanation", result.get("Generated Explanation", "")),
        "references": references,
        "session_id": session_id,
        "report_ready": True,
    }


@router.post("/api/summary", response_model=SummaryResponse)
def summary(req: SummaryRequest, request: Request):
    _, data_root = _authorize_cohort(req, request)
    _validate_generation_model(req.model)
    try:
        return run_summary_request(req, data_root=data_root)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logging.exception("Summary request failed: %s", e)
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/api/summary_preview", response_model=SummaryPreviewResponse)
def summary_preview(req: SummaryRequest, request: Request):
    cohort, data_root = _authorize_cohort(req, request)
    try:
        disease_config = _disease_config(req)
        expl_agent = get_expl_agent(
            cohort=cohort.slug,
            disease=disease_config.slug,
            data_root=data_root,
        )
        top, _ = expl_agent.gene_agent.get_top_genes(
            pid=req.individual_id,
            top_n=req.gene_count,
        )
        bottom = expl_agent.gene_agent.get_bottom_genes(
            pid=req.individual_id,
            bottom_n=req.gene_count,
        )
        genes = list(dict.fromkeys(
            list(top["Gene"].values)[: req.gene_count]
            + list(bottom["Gene"].values)[: req.gene_count]
        ))
        return {"genes": genes, "gene_count": len(genes)}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/api/summary/start", response_model=TaskStartResponse)
def start_summary_task(req: SummaryRequest, request: Request):
    cohort, data_root = _authorize_cohort(req, request)
    _validate_generation_model(req.model)
    try:
        _disease_config(req)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    task_id, created = create_task_once(
        "summary",
        cohort=cohort.slug,
        request_id=request.headers.get("X-XPRS-Request-ID"),
    )

    if not created:
        return {"task_id": task_id}

    def worker():
        try:
            result = run_summary_request(
                req,
                progress_callback=lambda msg: push_task_event(task_id, "progress", {"message": msg}),
                data_root=data_root,
            )
            finish_task(task_id, result)
        except Exception as e:
            logging.exception("Summary task failed")
            fail_task(task_id, str(e))

    threading.Thread(target=worker, daemon=True).start()
    return {"task_id": task_id}
