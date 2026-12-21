from __future__ import annotations

import asyncio
import base64
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as SASession

from backend.auth.dependencies import get_current_user, resolve_session
from backend.config import DOCUMENTS_DIR, WORKSPACES_DIR
from backend.database.engine import SessionLocal, get_db
from backend.database.models import (
    Conversation,
    LibraryFile,
    Memory,
    Message,
    ModelPreference,
    Project,
    ProjectFile,
    User,
    UserSetting,
)
from backend.models.ollama_client import READY_LOCAL_PROFILES, ollama_client
from backend.rag.vector_store import retrieve_document_context, search_memory_vectors
from backend.code_studio.router import FILE_BLOCK_RE, _safe_ws_dir, _safe_file
from backend.media.router import (
    ImageGenRequest,
    VideoGenRequest,
    generate_image as run_image_gen,
    generate_video as run_video_gen,
)
from backend.services.web_service import is_internet_available, search_web_free, search_web_images_free

PROFILE_BY_ID = {p["id"]: p for p in READY_LOCAL_PROFILES}
OLLAMA_IMAGE_HINTS = ("flux", "z-image", "sdxl", "image")

router = APIRouter(tags=["chat"])


class ConversationCreateRequest(BaseModel):
    title: str = Field(default="New chat", max_length=200)
    project_id: str | None = None
    model_name: str | None = None


class ConversationUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    is_pinned: bool | None = None
    is_archived: bool | None = None
    model_name: str | None = None
    project_id: str | None = None


class MessageUpdateRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=32000)


def _date_bucket(dt: datetime) -> str:
    now = datetime.now(timezone.utc)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    delta_days = (now.date() - dt.date()).days
    if delta_days <= 0:
        return "Today"
    if delta_days == 1:
        return "Yesterday"
    if delta_days <= 7:
        return "Previous 7 days"
    if delta_days <= 30:
        return "Previous 30 days"
    return "Older"


def _serialize_conversation(c: Conversation) -> dict:
    return {
        "id": c.id,
        "title": c.title,
        "project_id": c.project_id,
        "model_name": c.model_name,
        "is_pinned": c.is_pinned,
        "is_archived": c.is_archived,
        "date_bucket": _date_bucket(c.updated_at),
        "created_at": c.created_at.isoformat(),
        "updated_at": c.updated_at.isoformat(),
    }


def _serialize_message(m: Message) -> dict:
    try:
        meta = json.loads(m.metadata_json or "{}")
    except Exception:
        meta = {}
    return {
        "id": m.id,
        "conversation_id": m.conversation_id,
        "role": m.role,
        "content": m.content,
        "model_name": m.model_name,
        "tokens_generated": m.tokens_generated,
        "latency_ms": m.latency_ms,
        "metadata": meta,
        "created_at": m.created_at.isoformat(),
        "updated_at": m.updated_at.isoformat(),
    }


@router.get("/api/conversations")
def list_conversations(
    q: str = "",
    archived: bool = False,
    project_id: str = "",
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    query = db.query(Conversation).filter(
        Conversation.user_id == user.id,
        Conversation.is_archived.is_(archived),
    )
    if project_id:
        query = query.filter(Conversation.project_id == project_id)
    rows = query.order_by(Conversation.is_pinned.desc(), Conversation.updated_at.desc()).all()
    if q.strip():
        needle = q.strip().lower()
        filtered = []
        for c in rows:
            if needle in c.title.lower():
                filtered.append(c)
                continue
            has_msg = (
                db.query(Message)
                .filter(
                    Message.conversation_id == c.id,
                    Message.user_id == user.id,
                    Message.content.ilike(f"%{needle}%"),
                )
                .first()
            )
            if has_msg:
                filtered.append(c)
        rows = filtered
    return {"conversations": [_serialize_conversation(c) for c in rows]}


@router.post("/api/conversations", status_code=201)
def create_conversation(
    payload: ConversationCreateRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    proj_id = None
    if payload.project_id:
        proj = db.query(Project).filter_by(id=payload.project_id, user_id=user.id).first()
        if not proj:
            raise HTTPException(status_code=404, detail="Project not found.")
        proj_id = proj.id

    pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
    model_name = payload.model_name or (pref.default_model if pref else None)

    conv = Conversation(
        user_id=user.id,
        project_id=proj_id,
        title=payload.title.strip() or "New chat",
        model_name=model_name,
    )
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return {"conversation": _serialize_conversation(conv)}


@router.get("/api/conversations/{conversation_id}")
def get_conversation(
    conversation_id: str,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    conv = db.query(Conversation).filter_by(id=conversation_id, user_id=user.id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    msgs = (
        db.query(Message)
        .filter_by(conversation_id=conv.id, user_id=user.id)
        .order_by(Message.created_at.asc())
        .all()
    )
    return {
        "conversation": _serialize_conversation(conv),
        "messages": [_serialize_message(m) for m in msgs],
    }


@router.patch("/api/conversations/{conversation_id}")
def update_conversation(
    conversation_id: str,
    payload: ConversationUpdateRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    conv = db.query(Conversation).filter_by(id=conversation_id, user_id=user.id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    if payload.title is not None:
        conv.title = payload.title.strip()
    if payload.is_pinned is not None:
        conv.is_pinned = payload.is_pinned
    if payload.is_archived is not None:
        conv.is_archived = payload.is_archived
    if payload.model_name is not None:
        conv.model_name = payload.model_name
    if payload.project_id is not None:
        if payload.project_id == "":
            conv.project_id = None
        else:
            proj = db.query(Project).filter_by(id=payload.project_id, user_id=user.id).first()
            if not proj:
                raise HTTPException(status_code=404, detail="Project not found.")
            conv.project_id = proj.id
    db.commit()
    db.refresh(conv)
    return {"conversation": _serialize_conversation(conv)}


@router.delete("/api/conversations/{conversation_id}")
def delete_conversation(
    conversation_id: str,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    conv = db.query(Conversation).filter_by(id=conversation_id, user_id=user.id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    db.delete(conv)
    db.commit()
    return {"ok": True}


@router.patch("/api/messages/{message_id}")
def edit_message(
    message_id: str,
    payload: MessageUpdateRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    msg = db.query(Message).filter_by(id=message_id, user_id=user.id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found.")
    msg.content = payload.content.strip()
    db.commit()
    db.refresh(msg)
    return {"message": _serialize_message(msg)}


@router.delete("/api/messages/{message_id}")
def delete_message(
    message_id: str,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    msg = db.query(Message).filter_by(id=message_id, user_id=user.id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found.")
    db.delete(msg)
    db.commit()
    return {"ok": True}


async def _build_system_prompt_and_sources(
    db: SASession,
    user: User,
    conv: Conversation,
    user_query: str,
    attached_file_ids: list[str],
    pref: ModelPreference | None,
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    parts: list[str] = [
        "You are ZOONIE, a helpful, intelligent, offline-first personal AI assistant running locally on the user's device.\n"
        "Respond in a clear, warm, direct, conversational style like a world-class AI assistant:\n"
        "- Match response length to the question: give concise 1-3 sentence answers for simple questions, and well-structured detailed answers for complex topics.\n"
        "- Never open with robotic filler like 'Certainly!' or 'As an AI language model'. Get straight to the helpful answer.\n"
        "- Use clean Markdown when it improves readability: short paragraphs, `###` headings for multi-part answers, bullet lists with **bold lead-ins**, Markdown tables for comparisons, LaTeX (`$...$` / `$$...$$`) for math, and fenced code blocks with language tags.\n"
        "- For multi-step explanations or creative/coding tasks, you may close with one short, natural follow-up offer if helpful."
    ]
    if pref and pref.system_prompt.strip():
        parts.append(f"User default instructions:\n{pref.system_prompt.strip()}")

    project_file_ids: list[str] = []
    if conv.project_id:
        proj = db.query(Project).filter_by(id=conv.project_id, user_id=user.id).first()
        if proj:
            parts.append(f"Active Project Workspace: {proj.name}")
            if proj.custom_instructions.strip():
                parts.append(f"Project Custom Instructions:\n{proj.custom_instructions.strip()}")
            links = db.query(ProjectFile).filter_by(project_id=proj.id, user_id=user.id).all()
            project_file_ids = [lnk.library_file_id for lnk in links]

    # Persistent user memory (only if enabled in settings)
    memory_enabled = True
    setting = db.query(UserSetting).filter_by(user_id=user.id).first()
    if setting:
        try:
            mem_cfg = json.loads(setting.memory_json or "{}")
            memory_enabled = bool(mem_cfg.get("enabled", True))
        except Exception:
            pass

    used_memories: list[dict[str, Any]] = []
    if memory_enabled:
        active_mems = (
            db.query(Memory)
            .filter(
                Memory.user_id == user.id,
                Memory.is_enabled.is_(True),
                ((Memory.project_id.is_(None)) | (Memory.project_id == conv.project_id)),
            )
            .order_by(Memory.updated_at.desc())
            .limit(12)
            .all()
        )
        if active_mems:
            mem_lines = [f"- [{m.category}] {m.title}: {m.content}" for m in active_mems]
            parts.append("Saved User Memory (use gently when relevant):\n" + "\n".join(mem_lines))
            used_memories = [{"id": m.id, "title": m.title, "category": m.category} for m in active_mems[:6]]

    # RAG retrieval for attached documents or project knowledge base
    rag_file_ids = list(dict.fromkeys(attached_file_ids + project_file_ids))
    sources: list[dict[str, Any]] = []
    if rag_file_ids:
        # Ensure user owns all requested file_ids
        owned_files = (
            db.query(LibraryFile)
            .filter(LibraryFile.user_id == user.id, LibraryFile.id.in_(rag_file_ids))
            .all()
        )
        owned_ids = [f.id for f in owned_files]
        if owned_ids:
            hits = await retrieve_document_context(
                user_id=user.id,
                query=user_query,
                file_ids=owned_ids,
                top_k=5,
                preferred_embed_model=pref.embedding_model if pref else None,
            )
            if hits:
                sources = hits
                ctx_blocks = [
                    f"[Source: {h['filename']} (chunk {h['chunk_index']}, relevance {h['score']})]\n{h['content']}"
                    for h in hits
                ]
                parts.append(
                    "Retrieved Local Document Context (RAG):\n"
                    + "\n\n".join(ctx_blocks)
                    + "\n\nIMPORTANT: Clearly distinguish facts supported by the retrieved local documents above from your general model knowledge. Cite the filename when referencing document content."
                )

    return "\n\n".join(parts), sources, used_memories


def _load_image_base64(db: SASession, user_id: str, file_ids: list[str]) -> list[str]:
    if not file_ids:
        return []
    img_exts = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
    files = (
        db.query(LibraryFile)
        .filter(LibraryFile.user_id == user_id, LibraryFile.id.in_(file_ids))
        .all()
    )
    encoded: list[str] = []
    base = (DOCUMENTS_DIR / user_id).resolve()
    for f in files:
        if f.file_ext.lower() in img_exts:
            p = (base / f.stored_name).resolve()
            if p.is_relative_to(base) and p.exists():
                encoded.append(base64.b64encode(p.read_bytes()).decode("ascii"))
    return encoded


import re

_IMAGE_INTENT_RE = re.compile(
    r"^(?:/image\b|(?:please\s+)?(?:generate|create|draw|make|design|paint|render)\s+(?:me\s+)?(?:an?\s+)?(?:image|picture|photo|illustration|artwork|logo|poster|drawing|icon|svg)\b)",
    re.IGNORECASE,
)
_VIDEO_INTENT_RE = re.compile(
    r"^(?:/video\b|(?:please\s+)?(?:generate|create|make|render|animate)\s+(?:me\s+)?(?:an?\s+)?(?:video|clip|reel|animation|trailer|movie|storyboard)\b)",
    re.IGNORECASE,
)
_CODE_INTENT_RE = re.compile(r"^/code\b", re.IGNORECASE)
_AUTO_CODE_TASK_RE = re.compile(
    r"\b(write|create|build|fix|debug|refactor|implement)\b.{0,45}\b(python|javascript|typescript|html|css|react|nextjs|node|sql|java|c\+\+|rust|go|bash|powershell|script|function|component|api|website|app|program|algorithm)\b|```",
    re.IGNORECASE,
)
_AUTO_REASON_TASK_RE = re.compile(
    r"\b(prove|derive|step[\s-]by[\s-]step|compare|pros and cons|trade-?offs?|solve equation|probability|logic puzzle|architecture)\b",
    re.IGNORECASE,
)
_FENCED_CODE_RE = re.compile(r"```([a-zA-Z0-9_-]*)\n([\s\S]*?)```")

# Only run live web search when the query actually asks for current/live/external facts
# so greetings, coding, math, and general chat stream in <0.3s with zero web latency!
_LIVE_WEB_HINT_RE = re.compile(
    r"\b(latest|today|yesterday|tonight|this week|this month|this year|right now|currently|current|recent|recently|news|headline|weather|forecast|temperature|price|stock|share price|bitcoin|crypto|exchange rate|score|match|winner|who won|release date|released|2025|2026|2027|ceo of|president of|prime minister|population of|search (?:the )?web|look up|google|find online|live|show (?:me )?(?:some |a )?(?:pictures?|photos?|images?|pics?)|(?:pictures?|photos?|images?|pics?) of|what does .+ look like|tell me about|who is|what is|where is|with (?:pictures?|photos?|images?))\b",
    re.IGNORECASE,
)


def _needs_live_web_search(prompt: str) -> bool:
    p = prompt.strip()
    if len(p) < 8:
        return False
    return bool(_LIVE_WEB_HINT_RE.search(p))


def _detect_chat_mode(requested_mode: str, content: str) -> tuple[str, str]:
    """Return (effective_mode, cleaned_prompt)."""
    mode = (requested_mode or "auto").lower().strip()
    cleaned = content.strip()
    if mode in ("image", "video", "code"):
        cleaned = re.sub(r"^/(?:image|video|code)\s+", "", cleaned, flags=re.IGNORECASE).strip() or cleaned
        return mode, cleaned
    if _IMAGE_INTENT_RE.match(cleaned):
        return "image", re.sub(r"^/image\s+", "", cleaned, flags=re.IGNORECASE).strip() or cleaned
    if _VIDEO_INTENT_RE.match(cleaned):
        return "video", re.sub(r"^/video\s+", "", cleaned, flags=re.IGNORECASE).strip() or cleaned
    if _CODE_INTENT_RE.match(cleaned):
        return "code", re.sub(r"^/code\s+", "", cleaned, flags=re.IGNORECASE).strip() or cleaned
    return "chat", cleaned


def _extract_code_artifacts(full_text: str) -> list[dict[str, str]]:
    """Extract <<<FILE: path>>> blocks or runnable fenced code blocks for inline Chat Code Canvas."""
    files: list[dict[str, str]] = []
    for m in FILE_BLOCK_RE.finditer(full_text):
        files.append({"path": m.group(1).strip(), "content": m.group(2).strip("\r\n") + "\n"})
    if files:
        return files

    ext_map = {
        "html": "index.html",
        "htm": "index.html",
        "python": "main.py",
        "py": "main.py",
        "javascript": "script.js",
        "js": "script.js",
        "css": "styles.css",
    }
    seen: set[str] = set()
    for idx, m in enumerate(_FENCED_CODE_RE.finditer(full_text)):
        lang = (m.group(1) or "").lower().strip()
        body = m.group(2).strip("\r\n") + "\n"
        if lang in ext_map and len(body.strip()) > 12:
            fname = ext_map[lang]
            if fname in seen:
                base, ext = fname.rsplit(".", 1)
                fname = f"{base}_{idx + 1}.{ext}"
            seen.add(fname)
            files.append({"path": fname, "content": body})
    return files


@router.websocket("/ws/chat")
async def websocket_chat(websocket: WebSocket):
    await websocket.accept()
    token = websocket.query_params.get("token") or websocket.cookies.get("zoonie_session")
    with SessionLocal() as db:
        resolved = resolve_session(db, token)
        if not resolved:
            await websocket.send_json({"type": "error", "error": "Authentication required."})
            await websocket.close(code=4401)
            return
        user_id = resolved[0].id

    active_task: asyncio.Task | None = None

    async def run_generation(data: dict[str, Any]):
        action = data.get("action", "send")  # send | regenerate | continue
        conversation_id = data.get("conversation_id")
        content = (data.get("content") or "").strip()
        requested_model = (data.get("model") or "").strip()
        requested_mode = (data.get("mode") or "auto").strip()
        web_enabled = bool(data.get("web_enabled", True))
        attached_file_ids: list[str] = data.get("file_ids") or []
        image_filenames: list[str] = data.get("image_filenames") or []

        with SessionLocal() as db:
            user = db.query(User).filter_by(id=user_id, is_active=True).first()
            if not user:
                await websocket.send_json({"type": "error", "error": "User session invalid."})
                return

            conv = db.query(Conversation).filter_by(id=conversation_id, user_id=user.id).first()
            if not conv:
                await websocket.send_json({"type": "error", "error": "Conversation not found."})
                return

            profile = PROFILE_BY_ID.get(requested_model)
            is_ollama_image_model = any(h in requested_model.lower() for h in OLLAMA_IMAGE_HINTS) and not profile

            if profile and requested_mode == "auto":
                effective_mode, cleaned_prompt = _detect_chat_mode(profile["mode"], content)
            elif is_ollama_image_model and requested_mode == "auto":
                effective_mode, cleaned_prompt = ("image", content.strip())
            else:
                effective_mode, cleaned_prompt = (
                    _detect_chat_mode(requested_mode, content) if action == "send" else ("chat", content)
                )

            # Persist user message on normal send
            if action == "send":
                if not content:
                    await websocket.send_json({"type": "error", "error": "Message cannot be empty."})
                    return
                user_msg_obj = Message(
                    conversation_id=conv.id,
                    user_id=user.id,
                    role="user",
                    content=content,
                    metadata_json=json.dumps({"file_ids": attached_file_ids, "mode": effective_mode}),
                )
                db.add(user_msg_obj)
                if conv.title == "New chat":
                    conv.title = cleaned_prompt[:64] + ("..." if len(cleaned_prompt) > 64 else "")
                conv.updated_at = datetime.now(timezone.utc)
                db.commit()
                db.refresh(user_msg_obj)
                await websocket.send_json(
                    {
                        "type": "user_message",
                        "message": _serialize_message(user_msg_obj),
                        "conversation": _serialize_conversation(conv),
                    }
                )

            # -------------------------------------------------------
            # INLINE CHAT IMAGE GENERATION (ChatGPT-style inside chat)
            # -------------------------------------------------------
            if effective_mode == "image" and action == "send":
                target_engine = "ollama" if is_ollama_image_model else "auto"
                target_model_id = requested_model if is_ollama_image_model else "stabilityai/sdxl-turbo"

                # Seamless auto-connect if user picked an uncached Ollama image model directly
                if is_ollama_image_model:
                    st_chk = await ollama_client.check_status()
                    inst = await ollama_client.list_installed_models() if st_chk["running"] else []
                    if requested_model not in {m["name"] for m in inst}:
                        await websocket.send_json(
                            {
                                "type": "start",
                                "model": requested_model,
                                "mode": "image",
                                "status_text": f"Connecting {requested_model} locally for first-time use...",
                                "sources": [],
                                "memories": [],
                            }
                        )
                        try:
                            async for prog in ollama_client.pull_model_stream(requested_model):
                                pct = ""
                                if prog.get("completed") and prog.get("total"):
                                    pct = f" ({int(prog['completed'] / prog['total'] * 100)}%)"
                                await websocket.send_json(
                                    {
                                        "type": "status",
                                        "status_text": f"Connecting {requested_model}{pct}: {prog.get('status', 'downloading')}",
                                    }
                                )
                        except Exception as pull_exc:
                            await websocket.send_json(
                                {
                                    "type": "error",
                                    "error": f"Could not connect {requested_model} automatically ({pull_exc}). Switch to ZOONIE Image for instant offline generation.",
                                }
                            )
                            return

                await websocket.send_json(
                    {
                        "type": "start",
                        "model": requested_model if is_ollama_image_model else "ZOONIE Image Engine",
                        "mode": "image",
                        "status_text": (
                            "Creating your image (using Web FLUX when online, local offline fallback)..."
                            if web_enabled
                            else "Creating your image locally offline..."
                        ),
                        "sources": [],
                        "memories": [],
                    }
                )
                try:
                    img_res = await run_image_gen(
                        ImageGenRequest(
                            prompt=cleaned_prompt,
                            engine=target_engine,
                            model_id=target_model_id,
                            style="Cinematic",
                            use_web=web_enabled,
                        ),
                        user=user,
                        db=db,
                    )
                    item = img_res["item"]
                    assistant_msg = Message(
                        conversation_id=conv.id,
                        user_id=user.id,
                        role="assistant",
                        content=f"Here is the image I created locally for: **{cleaned_prompt}**",
                        model_name=item.get("engine", "Local Image Engine"),
                        metadata_json=json.dumps({"media": {"kind": "image", "item": item}}),
                    )
                    db.add(assistant_msg)
                    conv.updated_at = datetime.now(timezone.utc)
                    db.commit()
                    db.refresh(assistant_msg)
                    await websocket.send_json(
                        {"type": "done", "stopped": False, "message": _serialize_message(assistant_msg)}
                    )
                except HTTPException as exc:
                    await websocket.send_json({"type": "error", "error": exc.detail})
                except Exception as exc:
                    await websocket.send_json({"type": "error", "error": str(exc)})
                return

            # -------------------------------------------------------
            # INLINE CHAT VIDEO GENERATION (Real 24fps H.264 MP4 Video)
            # -------------------------------------------------------
            if effective_mode == "video" and action == "send":
                await websocket.send_json(
                    {
                        "type": "start",
                        "model": "ZOONIE Cinema Video Engine",
                        "mode": "video",
                        "status_text": (
                            "Directing scenes & generating free photorealistic MP4 video..."
                            if web_enabled
                            else "Directing scenes & rendering offline MP4 video..."
                        ),
                        "sources": [],
                        "memories": [],
                    }
                )

                async def _video_progress(text_msg: str):
                    await websocket.send_json({"type": "status", "status_text": text_msg})

                try:
                    vid_res = await run_video_gen(
                        VideoGenRequest(
                            prompt=cleaned_prompt,
                            scenes_count=3,
                            duration_sec=9,
                            aspect="16:9",
                            image_filenames=image_filenames,
                            use_web=web_enabled,
                        ),
                        user=user,
                        db=db,
                        progress_cb=_video_progress,
                    )
                    item = vid_res["item"]
                    assistant_msg = Message(
                        conversation_id=conv.id,
                        user_id=user.id,
                        role="assistant",
                        content=f"Here is your generated MP4 video for: **{cleaned_prompt}**",
                        model_name=item.get("engine", "ZOONIE Cinema Video Engine"),
                        metadata_json=json.dumps({"media": {"kind": "video", "item": item}}),
                    )
                    db.add(assistant_msg)
                    conv.updated_at = datetime.now(timezone.utc)
                    db.commit()
                    db.refresh(assistant_msg)
                    await websocket.send_json(
                        {"type": "done", "stopped": False, "message": _serialize_message(assistant_msg)}
                    )
                except HTTPException as exc:
                    await websocket.send_json({"type": "error", "error": exc.detail})
                except Exception as exc:
                    await websocket.send_json({"type": "error", "error": str(exc)})
                return

            # Discover local Ollama status and installed models
            runtime = await ollama_client.check_status()
            if not runtime["running"]:
                await websocket.send_json(
                    {
                        "type": "error",
                        "code": "OLLAMA_OFFLINE",
                        "error": (
                            "Local AI runtime (Ollama) is not running. Start Ollama locally to generate responses. "
                            "ZOONIE never silently falls back to cloud models."
                        ),
                    }
                )
                return

            chat_models = await ollama_client.list_chat_model_names()

            # Seamless auto-connect: if user directly picked an uncached Ollama model in chat, pull & connect it automatically!
            if requested_model and not profile and requested_model not in chat_models:
                await websocket.send_json(
                    {
                        "type": "start",
                        "model": requested_model,
                        "mode": effective_mode,
                        "status_text": f"Connecting {requested_model} locally via Ollama...",
                        "sources": [],
                        "memories": [],
                    }
                )
                try:
                    async for prog in ollama_client.pull_model_stream(requested_model):
                        pct = ""
                        if prog.get("completed") and prog.get("total"):
                            pct = f" ({int(prog['completed'] / prog['total'] * 100)}%)"
                        await websocket.send_json(
                            {
                                "type": "status",
                                "status_text": f"Connecting {requested_model}{pct}: {prog.get('status', 'preparing')}",
                            }
                        )
                    chat_models = await ollama_client.list_chat_model_names(force=True)
                except Exception as pull_exc:
                    fallback_hint = (
                        f" Switch to your ready offline model ({chat_models[0]}) or check internet for first-time sync."
                        if chat_models
                        else " Connect to internet once to sync this model."
                    )
                    await websocket.send_json(
                        {
                            "type": "error",
                            "error": f"Could not auto-connect '{requested_model}': {pull_exc}.{fallback_hint}",
                        }
                    )
                    return

            if not chat_models:
                await websocket.send_json(
                    {
                        "type": "error",
                        "code": "NO_LOCAL_MODEL",
                        "error": (
                            "No local AI model is cached yet. Select any model from the picker while online to auto-connect it locally."
                        ),
                    }
                )
                return

            pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
            has_attached_image = bool(_load_image_base64(db, user.id, attached_file_ids))
            fast_chat_pick = next(
                (m for pref_name in ("llama3.2", "gemma3", "phi4", "qwen3.5", "qwen2.5") for m in chat_models if m.lower().startswith(pref_name)),
                chat_models[0],
            )
            coder_pick = next((m for m in chat_models if "coder" in m.lower() or "code" in m.lower()), None)
            reasoner_pick = next((m for m in chat_models if "r1" in m.lower() or "qwen3" in m.lower()), None)
            vision_pick = next(
                (m for m in chat_models if any(v in m.lower() for v in ("moondream", "llava", "vl", "vision", "gemma3"))),
                None,
            )

            is_auto_code = bool(profile and profile["id"] == "zoonie:auto" and _AUTO_CODE_TASK_RE.search(cleaned_prompt))
            is_auto_reason = bool(profile and profile["id"] == "zoonie:auto" and not is_auto_code and _AUTO_REASON_TASK_RE.search(cleaned_prompt))

            if profile:
                if (profile["id"] == "zoonie:coder" or is_auto_code or effective_mode == "code") and coder_pick:
                    model_name = coder_pick
                    effective_mode = "code"
                elif (profile["id"] == "zoonie:reasoner" or is_auto_reason) and reasoner_pick:
                    model_name = reasoner_pick
                elif has_attached_image and vision_pick:
                    model_name = vision_pick
                else:
                    # ZOONIE Auto / Creative: pick the fastest GPU-resident model (llama3.2:3b) for instant replies!
                    model_name = fast_chat_pick
            elif requested_model and requested_model in chat_models:
                model_name = requested_model
            elif has_attached_image and vision_pick:
                model_name = vision_pick
            elif effective_mode == "code" and coder_pick:
                model_name = coder_pick
            else:
                model_name = conv.model_name or (pref.default_model if pref else "") or fast_chat_pick
            if model_name not in chat_models:
                model_name = fast_chat_pick

            conv.model_name = requested_model if profile else model_name

            if action == "regenerate":
                # Remove last assistant message if present
                last_msg = (
                    db.query(Message)
                    .filter_by(conversation_id=conv.id, user_id=user.id)
                    .order_by(Message.created_at.desc())
                    .first()
                )
                if last_msg and last_msg.role == "assistant":
                    db.delete(last_msg)
                    db.commit()

            # Assemble conversation history
            history = (
                db.query(Message)
                .filter_by(conversation_id=conv.id, user_id=user.id)
                .order_by(Message.created_at.asc())
                .all()
            )
            latest_user_text = next(
                (m.content for m in reversed(history) if m.role == "user"),
                content or "Continue",
            )
            system_prompt, sources, used_memories = await _build_system_prompt_and_sources(
                db, user, conv, latest_user_text, attached_file_ids, pref
            )

            # Live Web Search Grounding + Inline Pictures (ChatGPT style!)
            web_sources: list[dict[str, str]] = []
            web_images: list[dict[str, str]] = []
            if (
                web_enabled
                and effective_mode in ("chat", "auto")
                and action == "send"
                and _needs_live_web_search(cleaned_prompt)
            ):
                if await is_internet_available():
                    await websocket.send_json(
                        {
                            "type": "start",
                            "model": model_name,
                            "mode": effective_mode,
                            "status_text": "Searching the web & photos...",
                            "sources": sources,
                            "memories": used_memories,
                            "web_sources": [],
                            "web_images": [],
                        }
                    )
                    # Enrich follow-up queries with prior user topic when the message uses pronouns like "it/he/she/that"
                    search_query = cleaned_prompt
                    prev_users = [m.content for m in history if m.role == "user" and m.content.strip() != cleaned_prompt]
                    if prev_users and re.search(r"\b(it|its|he|him|his|she|her|they|them|their|that|this)\b", cleaned_prompt, re.IGNORECASE):
                        anchor = re.sub(r"^(?:what is|who is|tell me about|explain|show me pictures of)\s+", "", prev_users[-1].strip(), flags=re.IGNORECASE)[:60].strip()
                        if anchor and anchor.lower() not in cleaned_prompt.lower():
                            search_query = f"{anchor} {cleaned_prompt}"

                    try:
                        web_sources, web_images = await asyncio.wait_for(
                            asyncio.gather(
                                search_web_free(search_query, max_results=4),
                                search_web_images_free(search_query, max_images=4),
                            ),
                            timeout=4.0,
                        )
                    except Exception:
                        web_sources, web_images = [], []
                    if web_sources:
                        web_ctx = "\n\n".join(
                            f"[{i + 1}] {w['title']}\nURL: {w['url']}\nSnippet: {w['snippet']}"
                            for i, w in enumerate(web_sources)
                        )
                        system_prompt += (
                            "\n\nBackground Live Web Notes (optional reference ONLY):\n"
                            + web_ctx
                            + "\n\nUse your own reasoning and the full previous conversation context to decide which facts from these notes actually answer the user's specific question. "
                            "Do NOT copy-paste raw search snippets or dump a list of results. Ignore any unrelated web hits completely and answer clearly in your own words."
                        )

            if profile and profile.get("system_addon"):
                system_prompt += f"\n\n{profile['system_addon']}"

            if effective_mode == "code":
                system_prompt += (
                    "\n\nCODE CANVAS MODE (OpenCode): Write complete, directly runnable code. "
                    "For web apps output a single self-contained HTML file inside ```html ... ``` or <<<FILE: index.html>>> ... <<<END_FILE>>>. "
                    "For Python or JavaScript scripts output clean runnable code inside ```python ... ``` or ```javascript ... ``` so the user can execute or preview it directly inside the chat."
                )

            ollama_messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
            for m in history[-14:]:
                entry: dict[str, Any] = {"role": m.role, "content": m.content}
                if m.role == "user" and m.metadata_json and "file_ids" in m.metadata_json:
                    try:
                        m_meta = json.loads(m.metadata_json or "{}")
                        f_ids = m_meta.get("file_ids") or []
                        if f_ids:
                            imgs = _load_image_base64(db, user.id, f_ids)
                            if imgs:
                                entry["images"] = imgs
                    except Exception:
                        pass
                ollama_messages.append(entry)

            if action == "continue":
                ollama_messages.append(
                    {
                        "role": "user",
                        "content": "Continue directly from where you left off without repeating previous text.",
                    }
                )

            # Use 4096 context by default so 3B/4B models stay 100% in GPU VRAM; expand to 8192 for RAG/code
            needs_large_ctx = bool(sources or web_sources or effective_mode == "code")
            target_ctx = (pref.context_length if pref else 8192) if needs_large_ctx else min(pref.context_length if pref else 4096, 4096)

            # Enable thinking for ZOONIE Reasoner or auto-detected reasoning tasks on qwen3
            use_thinking: bool | None = None
            if "qwen3" in model_name.lower():
                use_thinking = bool((profile and profile["id"] == "zoonie:reasoner") or is_auto_reason)

            options = {
                "temperature": (
                    profile["temperature"]
                    if profile
                    else (0.25 if effective_mode == "code" else (pref.temperature if pref else 0.7))
                ),
                "top_p": pref.top_p if pref else 0.9,
                "num_predict": pref.max_tokens if pref else 1536,
                "num_ctx": target_ctx,
            }

            await websocket.send_json(
                {
                    "type": "start",
                    "model": model_name,
                    "mode": effective_mode,
                    "sources": sources,
                    "memories": used_memories,
                    "web_sources": web_sources,
                    "web_images": web_images,
                }
            )

            accumulated = ""
            accumulated_thinking = ""
            thinking_started_ms: int | None = None
            thinking_ms = 0
            in_think_tag = False
            final_tokens = 0
            final_latency = 0
            tok_per_sec = None
            stopped = False

            try:
                async for chunk in ollama_client.chat_stream(
                    model_name,
                    ollama_messages,
                    options,
                    think=use_thinking,
                    keep_alive="30m",
                ):
                    # 1) Native Ollama thinking field (e.g., qwen3.5:4b)
                    if chunk.get("thinking"):
                        if thinking_started_ms is None:
                            thinking_started_ms = chunk["latency_ms"]
                        accumulated_thinking += chunk["thinking"]
                        thinking_ms = max(100, chunk["latency_ms"] - thinking_started_ms)
                        await websocket.send_json(
                            {
                                "type": "thinking",
                                "delta": chunk["thinking"],
                                "thinking_ms": thinking_ms,
                            }
                        )

                    # 2) Handle <think>...</think> inline tags (e.g., deepseek-r1)
                    raw_delta = chunk.get("delta") or ""
                    if raw_delta:
                        rem = raw_delta
                        while rem:
                            if not in_think_tag:
                                idx_open = rem.find("<think>")
                                if idx_open != -1:
                                    before = rem[:idx_open]
                                    if before:
                                        accumulated += before
                                        await websocket.send_json(
                                            {
                                                "type": "token",
                                                "delta": before,
                                                "tokens": chunk["tokens"],
                                                "latency_ms": chunk["latency_ms"],
                                            }
                                        )
                                    in_think_tag = True
                                    if thinking_started_ms is None:
                                        thinking_started_ms = chunk["latency_ms"]
                                    rem = rem[idx_open + 7 :]
                                else:
                                    accumulated += rem
                                    await websocket.send_json(
                                        {
                                            "type": "token",
                                            "delta": rem,
                                            "tokens": chunk["tokens"],
                                            "latency_ms": chunk["latency_ms"],
                                        }
                                    )
                                    rem = ""
                            else:
                                idx_close = rem.find("</think>")
                                if idx_close != -1:
                                    t_part = rem[:idx_close]
                                    if t_part:
                                        accumulated_thinking += t_part
                                        thinking_ms = max(100, chunk["latency_ms"] - (thinking_started_ms or 0))
                                        await websocket.send_json(
                                            {
                                                "type": "thinking",
                                                "delta": t_part,
                                                "thinking_ms": thinking_ms,
                                            }
                                        )
                                    in_think_tag = False
                                    rem = rem[idx_close + 8 :]
                                else:
                                    accumulated_thinking += rem
                                    thinking_ms = max(100, chunk["latency_ms"] - (thinking_started_ms or 0))
                                    await websocket.send_json(
                                        {
                                            "type": "thinking",
                                            "delta": rem,
                                            "thinking_ms": thinking_ms,
                                        }
                                    )
                                    rem = ""

                    if chunk["done"]:
                        final_tokens = chunk["tokens"]
                        final_latency = chunk["latency_ms"]
                        tok_per_sec = chunk["tokens_per_second"]
            except asyncio.CancelledError:
                stopped = True
            except Exception as exc:
                await websocket.send_json({"type": "error", "error": str(exc)})
                return

            accumulated = accumulated.lstrip("\n")
            if accumulated.strip():
                # Detect runnable/previewable code files for inline Chat Code Canvas
                code_files = _extract_code_artifacts(accumulated)
                code_workspace: str | None = None
                if code_files:
                    code_workspace = f"chat-{conv.id[:8]}"
                    ws_dir = _safe_ws_dir(user.id, code_workspace)
                    for cf in code_files:
                        try:
                            dest = _safe_file(ws_dir, cf["path"])
                            dest.parent.mkdir(parents=True, exist_ok=True)
                            dest.write_text(cf["content"], encoding="utf-8")
                        except Exception:
                            pass

                if action == "continue":
                    last_assistant = (
                        db.query(Message)
                        .filter_by(conversation_id=conv.id, user_id=user.id, role="assistant")
                        .order_by(Message.created_at.desc())
                        .first()
                    )
                    if last_assistant:
                        last_assistant.content = (last_assistant.content + "\n" + accumulated).strip()
                        last_assistant.tokens_generated = (last_assistant.tokens_generated or 0) + final_tokens
                        conv.updated_at = datetime.now(timezone.utc)
                        db.commit()
                        db.refresh(last_assistant)
                        await websocket.send_json(
                            {
                                "type": "done",
                                "stopped": stopped,
                                "tokens_per_second": tok_per_sec,
                                "message": _serialize_message(last_assistant),
                            }
                        )
                        return

                assistant_msg = Message(
                    conversation_id=conv.id,
                    user_id=user.id,
                    role="assistant",
                    content=accumulated,
                    model_name=model_name,
                    tokens_generated=final_tokens,
                    latency_ms=final_latency,
                    metadata_json=json.dumps(
                        {
                            "sources": sources,
                            "web_sources": web_sources,
                            "web_images": web_images,
                            "memories": used_memories,
                            "tokens_per_second": tok_per_sec,
                            "stopped": stopped,
                            "mode": effective_mode,
                            "thinking": accumulated_thinking.strip() or None,
                            "thinking_ms": thinking_ms if accumulated_thinking.strip() else None,
                            "code_canvas": (
                                {"workspace": code_workspace, "files": code_files}
                                if code_files
                                else None
                            ),
                        }
                    ),
                )
                db.add(assistant_msg)
                conv.updated_at = datetime.now(timezone.utc)
                db.commit()
                db.refresh(assistant_msg)
                await websocket.send_json(
                    {
                        "type": "done",
                        "stopped": stopped,
                        "tokens_per_second": tok_per_sec,
                        "message": _serialize_message(assistant_msg),
                    }
                )
            else:
                await websocket.send_json({"type": "done", "stopped": True, "message": None})

    try:
        while True:
            raw = await websocket.receive_json()
            msg_type = raw.get("type")
            if msg_type == "stop":
                if active_task and not active_task.done():
                    active_task.cancel()
            elif msg_type in ("send", "regenerate", "continue"):
                if active_task and not active_task.done():
                    active_task.cancel()
                raw["action"] = msg_type
                active_task = asyncio.create_task(run_generation(raw))
    except WebSocketDisconnect:
        if active_task and not active_task.done():
            active_task.cancel()
