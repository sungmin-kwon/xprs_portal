from __future__ import annotations

import json
import logging
from collections import OrderedDict
from copy import deepcopy
from datetime import datetime
from pathlib import Path
from threading import RLock
from typing import Any

from fastapi import HTTPException

from config import EPHEMERAL_SESSION_LIMIT, LOG_DIR, SESSION_LOGGING_ENABLED


_MEMORY_SESSIONS: OrderedDict[tuple[str, str], dict[str, Any]] = OrderedDict()
_MEMORY_SESSIONS_LOCK = RLock()


def _memory_session_key(individual_id: str, session_id: str) -> tuple[str, str]:
    return individual_id, session_id


def _load_memory_session(individual_id: str, session_id: str) -> dict[str, Any] | None:
    key = _memory_session_key(individual_id, session_id)
    with _MEMORY_SESSIONS_LOCK:
        payload = _MEMORY_SESSIONS.get(key)
        if payload is None:
            return None
        _MEMORY_SESSIONS.move_to_end(key)
        return deepcopy(payload)


def _load_memory_session_by_id(
    session_id: str,
    individual_id: str | None = None,
) -> dict[str, Any] | None:
    with _MEMORY_SESSIONS_LOCK:
        if individual_id is not None:
            key = _memory_session_key(individual_id, session_id)
            payload = _MEMORY_SESSIONS.get(key)
            if payload is None:
                return None
            _MEMORY_SESSIONS.move_to_end(key)
            return deepcopy(payload)

        for key in reversed(_MEMORY_SESSIONS):
            if key[1] == session_id:
                _MEMORY_SESSIONS.move_to_end(key)
                return deepcopy(_MEMORY_SESSIONS[key])
    return None


def _save_memory_session(individual_id: str, session_id: str, payload: dict) -> None:
    key = _memory_session_key(individual_id, session_id)
    with _MEMORY_SESSIONS_LOCK:
        _MEMORY_SESSIONS[key] = deepcopy(payload)
        _MEMORY_SESSIONS.move_to_end(key)
        while len(_MEMORY_SESSIONS) > EPHEMERAL_SESSION_LIMIT:
            _MEMORY_SESSIONS.popitem(last=False)


def session_log_path(individual_id: str, session_id: str) -> Path:
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    return LOG_DIR / f"session_{individual_id}_{session_id}.json"


# One conversation per (cohort, individual). Each disease that has been
# summarised in it keeps its own block: the summary text, the model context
# used to answer follow-ups, the gene state and the PDF report payload. Every
# message is tagged with the disease it was asked or answered under, and the
# conversation-wide reference list tags each paper with the diseases it was
# cited for.
DISEASE_BLOCK_FIELDS = (
    "disease_display_name",
    "gene_count",
    "gene_count_used",
    "generation_model",
    "language",
    "simple_summary",
    "detailed_summary",
    "rag_context_compact",
    "model_safe_context",
    "report_payload",
    "summary_references",
    "conversation_state",
    "source_path",
    "threshold_used",
    "timings",
)


def empty_conversation_state() -> dict[str, Any]:
    return {
        "active_genes": [],
        "active_phenotypes": [],
        "active_intent": None,
        "last_user_query": None,
        "last_resolved_question": None,
    }


def _normalize_conversation(payload: dict) -> dict:
    """Give sessions written before the per-individual conversation a disease block.

    Older sessions held one disease's summary at the top level. They become a
    conversation with one block, so a stored conversation still opens.
    """
    diseases = payload.get("diseases")
    if not isinstance(diseases, dict):
        diseases = {}
        payload["diseases"] = diseases
    legacy_disease = payload.get("disease")
    if legacy_disease and legacy_disease not in diseases and (
        payload.get("simple_summary") or payload.get("report_payload") or payload.get("messages")
    ):
        block = {field: payload.get(field) for field in DISEASE_BLOCK_FIELDS if field in payload}
        block["summary_references"] = list(payload.get("references") or [])
        block.setdefault("conversation_state", empty_conversation_state())
        diseases[legacy_disease] = block
    for message in payload.get("messages") or []:
        if isinstance(message, dict) and legacy_disease:
            message.setdefault("disease", legacy_disease)
    for ref in payload.get("references") or []:
        if isinstance(ref, dict) and legacy_disease and not ref.get("diseases"):
            ref["diseases"] = [legacy_disease]
    return payload


def _normalize_legacy_payload(payload: dict) -> dict:
    if "individual_id" not in payload and "patient_id" in payload:
        payload["individual_id"] = payload.pop("patient_id")
    report = payload.get("report_payload")
    if isinstance(report, dict) and "individual_id" not in report and "patient_id" in report:
        report["individual_id"] = report.pop("patient_id")
    return _normalize_conversation(payload)


def disease_block(session: dict, disease: str) -> dict[str, Any]:
    """The stored block for one disease, or an empty dict if it has no summary yet."""
    block = (session.get("diseases") or {}).get(disease)
    return block if isinstance(block, dict) else {}


def disease_view(session: dict, disease: str) -> dict[str, Any]:
    """A single-disease copy of the session, shaped like the pre-2026-12 format.

    The PDF report reads one disease's summary, references and report payload.
    """
    view = deepcopy(session)
    view.pop("diseases", None)
    block = disease_block(session, disease)
    for field in DISEASE_BLOCK_FIELDS:
        if field in block:
            view[field] = deepcopy(block[field])
    view["disease"] = disease
    view["references"] = deepcopy(block.get("summary_references") or [])
    view["messages"] = [
        deepcopy(message) for message in session.get("messages") or []
        if isinstance(message, dict) and message.get("disease") == disease
    ]
    return view


def tag_reference_diseases(references: list[dict[str, Any]], numbers: set[int], disease: str) -> None:
    """Record that the references with these numbers were cited for `disease`."""
    for ref in references:
        try:
            n = int(ref.get("n"))
        except (TypeError, ValueError):
            continue
        if n not in numbers:
            continue
        tagged = [value for value in ref.get("diseases") or [] if isinstance(value, str)]
        if disease not in tagged:
            tagged.append(disease)
        ref["diseases"] = tagged


def load_session_log(individual_id: str, session_id: str) -> dict:
    memory_payload = _load_memory_session(individual_id, session_id)
    if memory_payload is not None:
        return _normalize_legacy_payload(memory_payload)

    path = session_log_path(individual_id, session_id)
    if path.exists():
        try:
            with open(path, "r", encoding="utf-8") as f:
                payload = _normalize_legacy_payload(json.load(f))
                payload.setdefault("simple_summary", "")
                payload.setdefault("detailed_summary", "")
                payload.setdefault("rag_context_compact", "")
                payload.setdefault("model_safe_context", "")
                payload.setdefault("report_payload", {})
                payload.setdefault("references", [])
                payload.setdefault("timings", {})
                payload.setdefault("language", "en")
                payload.setdefault("gene_count", None)
                payload.setdefault("messages", [])
                payload.setdefault("conversation_state", {
                    "active_genes": [],
                    "active_phenotypes": [],
                    "active_intent": None,
                    "last_user_query": None,
                    "last_resolved_question": None,
                })
                return payload
        except Exception as e:
            logging.error("Failed to read session log %s: %s", path, e)

    now_iso = datetime.now().isoformat()
    return {
        "session_id": session_id,
        "individual_id": individual_id,
        "created_at": now_iso,
        "updated_at": now_iso,
        "sig_threshold": None,
        "gene_count": 2,
        "conversation_state": empty_conversation_state(),
        "diseases": {},
        "simple_summary": "",
        "detailed_summary": "",
        "rag_context_compact": "",
        "model_safe_context": "",
        "report_payload": {},
        "references": [],
        "timings": {},
        "language": "en",
        "messages": [],
    }


def find_session_log_path(session_id: str, individual_id: str | None = None) -> Path:
    if individual_id:
        path = session_log_path(individual_id, session_id)
        if path.exists():
            return path
        raise HTTPException(status_code=404, detail="Session log not found")

    matches = sorted(LOG_DIR.glob(f"session_*_{session_id}.json"))
    if not matches:
        raise HTTPException(status_code=404, detail="Session log not found")
    return matches[0]


def load_session_log_by_id(session_id: str, individual_id: str | None = None) -> dict[str, Any]:
    memory_payload = _load_memory_session_by_id(
        session_id,
        individual_id=individual_id,
    )
    if memory_payload is not None:
        payload = _normalize_legacy_payload(memory_payload)
        payload.setdefault("simple_summary", "")
        payload.setdefault("detailed_summary", "")
        payload.setdefault("rag_context_compact", "")
        payload.setdefault("model_safe_context", "")
        payload.setdefault("report_payload", {})
        payload.setdefault("references", [])
        payload.setdefault("timings", {})
        payload.setdefault("language", "en")
        payload.setdefault("gene_count", None)
        payload.setdefault("messages", [])
        return payload

    path = find_session_log_path(session_id, individual_id=individual_id)
    try:
        with open(path, "r", encoding="utf-8") as f:
            payload = _normalize_legacy_payload(json.load(f))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to read session log: {exc}") from exc

    payload.setdefault("simple_summary", "")
    payload.setdefault("detailed_summary", "")
    payload.setdefault("report_payload", {})
    payload.setdefault("references", [])
    payload.setdefault("timings", {})
    payload.setdefault("language", "en")
    payload.setdefault("gene_count", None)
    payload.setdefault("messages", [])
    return payload


def build_chat_markdown(session: dict[str, Any]) -> str:
    diseases = session.get("diseases") or {}

    def disease_name(slug: str | None) -> str:
        block = diseases.get(slug) if slug else None
        return (block or {}).get("disease_display_name") or (slug or "").replace("_", " ").title()

    summarised = [disease_name(slug) for slug in diseases]
    lines = [
        "# XPRS Session Chat Export",
        "",
        f"- Session ID: {session.get('session_id') or ''}",
        f"- Individual ID: {session.get('individual_id') or ''}",
        f"- Language: {session.get('language') or 'en'}",
        f"- Diseases summarised: {', '.join(summarised) if summarised else 'none'}",
        f"- Created At: {session.get('created_at') or ''}",
        f"- Updated At: {session.get('updated_at') or ''}",
        "",
    ]

    for msg in session.get("messages") or []:
        role = (msg.get("role") or "assistant").capitalize()
        msg_type = msg.get("type") or "message"
        label = f"{msg_type} · {disease_name(msg.get('disease'))}" if msg.get("disease") else msg_type
        timestamp = msg.get("timestamp") or ""
        lines.extend([
            f"## {role} ({label})",
            "",
            f"_Timestamp: {timestamp}_",
            "",
            str(msg.get("content") or "").rstrip(),
            "",
        ])

    if session.get("references"):
        lines.extend([
            "## References",
            "",
        ])
        for ref in session.get("references", []):
            title = ref.get("title") or "Untitled"
            gene = ref.get("gene") or ""
            url = ref.get("url") or ""
            cited_for = ", ".join(disease_name(slug) for slug in ref.get("diseases") or [])
            lines.append(
                f"- [{ref.get('n', '')}] {title}"
                + (f" ({gene})" if gene else "")
                + (f" — cited for {cited_for}" if cited_for else "")
                + (f" - {url}" if url else "")
            )
        lines.append("")

    return "\n".join(lines).strip() + "\n"


def save_session_log(individual_id: str, session_id: str, payload: dict) -> None:
    payload["updated_at"] = datetime.now().isoformat()
    path = session_log_path(individual_id, session_id)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)


def maybe_save_session_log(
    individual_id: str,
    session_id: str,
    payload: dict,
    *,
    force_ephemeral: bool = False,
) -> None:
    if SESSION_LOGGING_ENABLED and not force_ephemeral:
        save_session_log(individual_id, session_id, payload)
        return
    payload["updated_at"] = datetime.now().isoformat()
    _save_memory_session(individual_id, session_id, payload)
