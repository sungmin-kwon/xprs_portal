from __future__ import annotations

import logging
import threading
import uuid
from datetime import datetime

from fastapi import APIRouter, HTTPException, Request

import config
from disease_registry import enabled_disease_config, get_disease_config
from runtime_agents import get_expl_agent
from schemas import ChatRequest, ChatResponse, TaskStartResponse
import re

from session_logs import disease_block, load_session_log, maybe_save_session_log, tag_reference_diseases
from task_manager import create_task_once, fail_task, finish_task, push_task_event
from cohort_registry import get_cohort_config
from kpredict_access import require_kpredict_access
from kpredict_data import available_diseases

router = APIRouter()


def _authorize_cohort(req: ChatRequest, request: Request):
    try:
        cohort = get_cohort_config(req.cohort)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if cohort.slug == "kpredict":
        root = require_kpredict_access(request)
        if req.disease not in available_diseases(root):
            raise HTTPException(status_code=404, detail="Disease data not found")
        if any(slug not in available_diseases(root) for slug in req.also_diseases):
            raise HTTPException(status_code=404, detail="Disease data not found")
        return cohort, root
    return cohort, None


def _disease_config(req: ChatRequest):
    cohort = get_cohort_config(req.cohort)
    if cohort.slug == "kpredict":
        return get_disease_config(req.disease)
    return enabled_disease_config(req.disease)


def _combined_diseases(req: ChatRequest) -> list:
    """Disease configs for a question that combines diseases, selected first.

    Empty for an ordinary question. Raises ValueError for unknown diseases or
    more than cross_disease.MAX_DISEASES in total.
    """
    from agents.cross_disease import MAX_DISEASES

    others = [slug for slug in dict.fromkeys(req.also_diseases) if slug != req.disease]
    if not others:
        return []
    if len(others) + 1 > MAX_DISEASES:
        raise ValueError(f"A question can combine at most {MAX_DISEASES} diseases")
    selected = _disease_config(req)
    return [selected] + [_disease_config(req.model_copy(update={"disease": slug})) for slug in others]


def _validate_generation_model(model: str | None) -> None:
    if model and model not in config.GENERATION_MODEL_IDS:
        raise HTTPException(status_code=400, detail=f"Unsupported generation model: {model}")


def _latest_assistant_response(session: dict) -> str:
    """The last answer shown in the conversation, whatever its disease.

    Only the translation path uses it ("translate that into Korean"), and it
    refers to the answer the reader just saw.
    """
    for message in reversed(session.get("messages") or []):
        if not isinstance(message, dict) or message.get("role") != "assistant":
            continue
        content = str(message.get("content") or "").strip()
        if content:
            return content
    return ""


def run_cross_disease_request(req: ChatRequest, configs: list, progress_callback=None, data_root=None) -> ChatResponse:
    """Answer a question that combines the selected disease with others.

    Every disease must already have a summary in this conversation (decided
    2026-12-16: the reader is offered to summarise first; nothing is gathered
    silently).
    """
    from agents.cross_disease import DiseaseContext, answer_cross_disease

    cohort = get_cohort_config(req.cohort)
    session_id = req.session_id or str(uuid.uuid4())
    session = load_session_log(req.individual_id, session_id)
    contexts = []
    for disease_config in configs:
        block = disease_block(session, disease_config.slug)
        if not (block.get("simple_summary") or block.get("report_payload")):
            raise ValueError(f"Summarise {disease_config.display_name} before asking about it together with other diseases")
        agent = get_expl_agent(req.model, cohort=cohort.slug, disease=disease_config.slug, data_root=data_root)
        contexts.append(DiseaseContext(disease_config.slug, disease_config.display_name, agent, block))

    result = answer_cross_disease(
        pid=req.individual_id,
        question=req.query,
        contexts=contexts,
        existing_references=session.get("references", []),
        language=req.language or session.get("language", "en"),
        progress_callback=progress_callback,
        rerank=req.rerank,
    )
    answer_id = str(uuid.uuid4())
    answer_text = result["Generated Answer"]
    references = result.get("References", [])
    slugs = [config_.slug for config_ in configs]
    session["cohort"] = cohort.slug
    if result.get("Store In History", True):
        for role, kind, content in (("user", "followup", req.query), ("assistant", "followup_answer", answer_text)):
            message = {
                "role": role,
                "type": kind,
                # The selected disease, as for any answer; `diseases` lists all of them.
                "disease": slugs[0],
                "diseases": slugs,
                "timestamp": datetime.now().isoformat(),
                "content": content,
            }
            if role == "assistant":
                message.update({"model": req.model or config.DEFAULT_GENERATION_MODEL, "answer_id": answer_id})
            session["messages"].append(message)
    for slug, numbers in (result.get("Cited By Disease") or {}).items():
        tag_reference_diseases(references, set(numbers), slug)
    session["references"] = references
    session["language"] = req.language or session.get("language", "en")
    maybe_save_session_log(req.individual_id, session_id, session, force_ephemeral=cohort.slug == "kpredict")
    return ChatResponse(answer=answer_text, answer_id=answer_id, session_id=session_id, references=references)


def run_chat_request(req: ChatRequest, progress_callback=None, data_root=None) -> ChatResponse:
    combined = _combined_diseases(req)
    if combined:
        return run_cross_disease_request(req, combined, progress_callback=progress_callback, data_root=data_root)
    disease_config = _disease_config(req)
    cohort = get_cohort_config(req.cohort)
    expl_agent = get_expl_agent(
        req.model,
        cohort=cohort.slug,
        disease=disease_config.slug,
        data_root=data_root,
    )
    answer_id = str(uuid.uuid4())
    session_id = req.session_id or str(uuid.uuid4())
    session = load_session_log(req.individual_id, session_id)
    session["cohort"] = cohort.slug
    # The conversation spans diseases, but every answer is built from one
    # disease's context: the selected one, as before the conversation was
    # shared. A disease without a summary yet has an empty block.
    block = disease_block(session, disease_config.slug)
    try:
        gene_count = int(block.get("gene_count") or block.get("gene_count_used") or 5)
    except (TypeError, ValueError):
        gene_count = 5
    gene_count = max(1, min(gene_count, expl_agent.MAX_SUMMARY_GENES))
    existing_references = session.get("references", [])
    # K-PREDICT summaries contain locally calculated scores for display, so the
    # ordinary follow-up prompt never receives prior assistant messages. A
    # dedicated translation path may use the latest answer only after masking
    # private values and restoring them locally after the model response.
    # Public-cohort history is limited to this disease's messages, as it was
    # when each disease had its own conversation.
    disease_messages = [
        msg for msg in session.get("messages", [])
        if isinstance(msg, dict) and msg.get("disease") == disease_config.slug
    ]
    recent_history = [] if cohort.slug == "kpredict" else [
        str(msg.get("content") or "")
        for msg in disease_messages[-4:]
        if msg.get("content")
    ]
    followup_result = expl_agent.answer_followup(
        req.individual_id,
        req.query,
        gene_count=gene_count,
        existing_references=existing_references,
        summary_context={
            "Detailed Explanation": block.get("detailed_summary", ""),
            "Generated Explanation": block.get("detailed_summary", ""),
            # In the summary's own numbering, which its model context uses;
            # cited papers are mapped to conversation numbers afterwards.
            "References": block.get("summary_references") or [],
            "RAG Context Compact": block.get("rag_context_compact", ""),
            "Model Safe Context": block.get("model_safe_context", ""),
            "Report Payload": block.get("report_payload", {}),
            "Gene Count Used": block.get("gene_count_used") or gene_count,
        },
        conversation_history=recent_history,
        conversation_state=(
            block.get("conversation_state")
            or (session.get("followup_states") or {}).get(disease_config.slug)
            or {}
        ),
        prior_assistant_response=_latest_assistant_response(session),
        language=req.language or session.get("language", "en"),
        progress_callback=progress_callback,
        rerank=req.rerank,
    )
    answer_text = followup_result["Generated Answer"]
    references = followup_result.get("References", [])
    store_in_history = bool(followup_result.get("Store In History", True))

    if store_in_history:
        session["messages"].append({
            "role": "user",
            "type": "followup",
            "disease": disease_config.slug,
            "timestamp": datetime.now().isoformat(),
            "content": req.query,
        })

        session["messages"].append({
            "role": "assistant",
            "type": "followup_answer",
            "disease": disease_config.slug,
            "model": req.model or config.DEFAULT_GENERATION_MODEL,
            "timestamp": datetime.now().isoformat(),
            "answer_id": answer_id,
            "content": answer_text,
        })
    next_state = followup_result.get("Conversation State")
    if next_state is not None:
        if block:
            block["conversation_state"] = next_state
        else:
            # No summary for this disease yet: keep the gene state apart from
            # the summary blocks, which also decide whether a PDF exists.
            session.setdefault("followup_states", {})[disease_config.slug] = next_state
    cited = {int(n) for n in re.findall(r"\[(\d+)\]", answer_text)}
    tag_reference_diseases(references, cited, disease_config.slug)
    session["references"] = references
    session["language"] = req.language or session.get("language", "en")

    maybe_save_session_log(
        req.individual_id,
        session_id,
        session,
        force_ephemeral=cohort.slug == "kpredict",
    )
    return ChatResponse(
        answer=answer_text,
        answer_id=answer_id,
        session_id=session_id,
        references=references,
    )


@router.post("/api/chat", response_model=ChatResponse)
def chat(req: ChatRequest, request: Request):
    _, data_root = _authorize_cohort(req, request)
    _validate_generation_model(req.model)
    try:
        return run_chat_request(req, data_root=data_root)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logging.exception("Chat request failed: %s", e)
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/api/chat/start", response_model=TaskStartResponse)
def start_chat_task(req: ChatRequest, request: Request):
    cohort, data_root = _authorize_cohort(req, request)
    _validate_generation_model(req.model)
    try:
        _disease_config(req)
        _combined_diseases(req)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    task_id, created = create_task_once(
        "chat",
        cohort=cohort.slug,
        request_id=request.headers.get("X-XPRS-Request-ID"),
    )

    if not created:
        return {"task_id": task_id}

    def worker():
        try:
            result = run_chat_request(
                req,
                progress_callback=lambda msg: push_task_event(task_id, "progress", {"message": msg}),
                data_root=data_root,
            )
            finish_task(task_id, result.model_dump())
        except Exception as e:
            logging.exception("Chat task failed")
            fail_task(task_id, str(e))

    threading.Thread(target=worker, daemon=True).start()
    return {"task_id": task_id}
