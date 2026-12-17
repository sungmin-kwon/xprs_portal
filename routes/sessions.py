from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from session_logs import build_chat_markdown, load_session_log_by_id
from kpredict_access import require_kpredict_access

router = APIRouter()


@router.get("/api/session/{session_id}/chat.md")
def export_chat_markdown(session_id: str, request: Request):
    session = load_session_log_by_id(session_id)
    if session.get("cohort") == "kpredict":
        require_kpredict_access(request)
    content = build_chat_markdown(session)
    filename = f"xprs_chat_{session.get('individual_id') or 'session'}_{session_id}.md"
    return StreamingResponse(
        iter([content.encode("utf-8")]),
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/api/session/{session_id}/conversation")
def session_conversation(
    session_id: str,
    request: Request,
    individual_id: str,
    cohort: str,
    disease: str | None = None,  # accepted from older pages; the conversation spans diseases
):
    """Return the visible messages of one individual's conversation.

    The workspace keeps one conversation per (cohort, individual) across
    diseases and restores it after a page load instead of regenerating
    summaries. Each message carries the disease it belongs to. The reference
    list is literature metadata with the diseases each paper was cited for.
    The model context, report payloads and timings stay on the server. A
    session that belongs to another individual or cohort is reported as
    missing.
    """
    session = load_session_log_by_id(session_id, individual_id=individual_id)
    if session.get("cohort") == "kpredict" or cohort == "kpredict":
        require_kpredict_access(request)
    if session.get("individual_id") != individual_id or session.get("cohort") != cohort:
        raise HTTPException(status_code=404, detail="Session log not found")
    default_model = session.get("generation_model")
    messages = [
        {
            "role": message.get("role"),
            "type": message.get("type"),
            "disease": message.get("disease"),
            # Questions that combine diseases list all of them.
            "diseases": message.get("diseases") or None,
            "model": message.get("model") or default_model,
            "content": message.get("content", ""),
        }
        for message in session.get("messages", [])
        if message.get("role") in {"user", "assistant"} and message.get("content")
    ]
    summarised = [
        slug for slug, block in (session.get("diseases") or {}).items()
        if isinstance(block, dict) and (block.get("simple_summary") or block.get("report_payload"))
    ]
    return {
        "session_id": session_id,
        "individual_id": individual_id,
        "cohort": cohort,
        "language": session.get("language", "en"),
        "generation_model": default_model,
        "summarised_diseases": summarised,
        "references": session.get("references", []),
        "messages": messages,
    }


@router.get("/api/session/{session_id}/chat.json")
def export_chat_json(session_id: str, request: Request):
    session = load_session_log_by_id(session_id)
    if session.get("cohort") == "kpredict":
        require_kpredict_access(request)
    filename = f"xprs_chat_{session.get('individual_id') or 'session'}_{session_id}.json"
    payload = json.dumps(session, ensure_ascii=False, indent=2).encode("utf-8")
    return StreamingResponse(
        iter([payload]),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
