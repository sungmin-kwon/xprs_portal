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
    disease: str,
    cohort: str,
):
    """Return the visible messages of one stored session, for the dashboard.

    The dashboard keeps one session per (cohort, individual, disease) and
    restores it after a page load instead of regenerating the summary. Only
    the displayed text is returned: the model context, report payload and
    timings stay on the server. A session that belongs to a different
    individual, disease or cohort is reported as missing, so a stale browser
    entry can never show one disease's conversation under another.
    """
    session = load_session_log_by_id(session_id, individual_id=individual_id)
    if session.get("cohort") == "kpredict" or cohort == "kpredict":
        require_kpredict_access(request)
    if (
        session.get("individual_id") != individual_id
        or session.get("disease") != disease
        or session.get("cohort") != cohort
    ):
        raise HTTPException(status_code=404, detail="Session log not found")
    messages = [
        {
            "role": message.get("role"),
            "type": message.get("type"),
            "content": message.get("content", ""),
        }
        for message in session.get("messages", [])
        if message.get("role") in {"user", "assistant"} and message.get("content")
    ]
    return {
        "session_id": session_id,
        "individual_id": individual_id,
        "disease": disease,
        "cohort": cohort,
        "language": session.get("language", "en"),
        "generation_model": session.get("generation_model"),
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
