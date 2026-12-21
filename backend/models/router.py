from __future__ import annotations

import json
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as SASession

from backend.auth.dependencies import get_current_user
from backend.database.engine import get_db
from backend.database.models import AppSetting, LocalModel, ModelPreference, User
from backend.models.ollama_client import (
    READY_LOCAL_PROFILES,
    RECOMMENDED_CATALOG,
    ollama_client,
)

router = APIRouter(prefix="/api/models", tags=["models"])


class PullModelRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=180)


class ModelPreferenceUpdate(BaseModel):
    default_model: str | None = None
    embedding_model: str | None = None
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)
    top_p: float | None = Field(default=None, ge=0.05, le=1.0)
    max_tokens: int | None = Field(default=None, ge=64, le=32768)
    context_length: int | None = Field(default=None, ge=512, le=131072)
    system_prompt: str | None = Field(default=None, max_length=8000)


class PlaygroundCompareRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=16000)
    system_prompt: str = ""
    model: str = Field(..., min_length=1, max_length=180)
    temperature: float = Field(default=0.7, ge=0.0, le=2.0)
    top_p: float = Field(default=0.9, ge=0.05, le=1.0)
    max_tokens: int = Field(default=1024, ge=64, le=16384)
    context_length: int = Field(default=4096, ge=512, le=65536)


def _is_offline_mode(db: SASession) -> bool:
    row = db.query(AppSetting).filter_by(key="network").first()
    if not row:
        return True
    try:
        data = json.loads(row.value_json)
        return bool(data.get("offline_mode", True)) and not bool(data.get("allow_model_downloads", True))
    except Exception:
        return False


def _sync_models_table(db: SASession, installed: list[dict]):
    seen_names = {m["name"] for m in installed}
    existing_all = {row.name: row for row in db.query(LocalModel).all()}

    for m in installed:
        row = existing_all.get(m["name"])
        if row:
            row.family = m["family"]
            row.size_bytes = m["size_bytes"]
            row.quantization = m["quantization"]
            row.context_length = m["context_length"]
            row.parameter_size = m["parameter_size"]
            row.digest = m["digest"]
            row.is_installed = True
            row.is_embedding_model = m["is_embedding_model"]
            row.runtime_status = m["runtime_status"]
        else:
            db.add(
                LocalModel(
                    name=m["name"],
                    family=m["family"],
                    size_bytes=m["size_bytes"],
                    quantization=m["quantization"],
                    context_length=m["context_length"],
                    parameter_size=m["parameter_size"],
                    digest=m["digest"],
                    is_installed=True,
                    is_embedding_model=m["is_embedding_model"],
                    runtime_status=m["runtime_status"],
                )
            )

    for name, row in existing_all.items():
        if name not in seen_names:
            row.is_installed = False
            row.runtime_status = "not_installed"
    db.commit()


@router.get("")
async def list_models(
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    status_info = await ollama_client.check_status()
    installed: list[dict] = []
    if status_info["running"]:
        try:
            installed = await ollama_client.list_installed_models()
            _sync_models_table(db, installed)
        except Exception as exc:
            status_info["error"] = str(exc)

    installed_names = {m["name"] for m in installed}
    pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
    if not pref:
        pref = ModelPreference(user_id=user.id)
        db.add(pref)
        db.commit()
        db.refresh(pref)

    # Auto-pick first installed chat model & embedding model if unset or removed
    chat_installed = [m["name"] for m in installed if not m["is_embedding_model"]]
    embed_installed = [m["name"] for m in installed if m["is_embedding_model"]]
    changed_pref = False
    if (not pref.default_model or pref.default_model not in installed_names) and chat_installed:
        pref.default_model = chat_installed[0]
        changed_pref = True
    if (not pref.embedding_model or pref.embedding_model not in installed_names) and embed_installed:
        pref.embedding_model = embed_installed[0]
        changed_pref = True
    if changed_pref:
        db.commit()

    available_catalog = [
        {**c, "is_installed": c["name"] in installed_names} for c in RECOMMENDED_CATALOG
    ]

    return {
        "runtime": status_info,
        "profiles": READY_LOCAL_PROFILES,
        "installed": installed,
        "available": available_catalog,
        "preferences": {
            "default_model": pref.default_model,
            "embedding_model": pref.embedding_model,
            "temperature": pref.temperature,
            "top_p": pref.top_p,
            "max_tokens": pref.max_tokens,
            "context_length": pref.context_length,
            "system_prompt": pref.system_prompt,
        },
    }


@router.put("/preferences")
def update_preferences(
    payload: ModelPreferenceUpdate,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
    if not pref:
        pref = ModelPreference(user_id=user.id)
        db.add(pref)

    for field in (
        "default_model",
        "embedding_model",
        "temperature",
        "top_p",
        "max_tokens",
        "context_length",
        "system_prompt",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(pref, field, val)
    db.commit()
    db.refresh(pref)
    return {
        "preferences": {
            "default_model": pref.default_model,
            "embedding_model": pref.embedding_model,
            "temperature": pref.temperature,
            "top_p": pref.top_p,
            "max_tokens": pref.max_tokens,
            "context_length": pref.context_length,
            "system_prompt": pref.system_prompt,
        }
    }


@router.post("/pull")
async def pull_model(
    payload: PullModelRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    if _is_offline_mode(db):
        raise HTTPException(
            status_code=403,
            detail="Strict Offline Mode is active. Enable model downloads in Settings > Network to pull new local models.",
        )

    status_info = await ollama_client.check_status()
    if not status_info["running"]:
        raise HTTPException(
            status_code=503,
            detail="Ollama local runtime is not running. Start Ollama to download models.",
        )

    async def event_stream():
        try:
            async for progress in ollama_client.pull_model_stream(payload.name.strip()):
                yield f"data: {json.dumps(progress)}\n\n"
            yield f"data: {json.dumps({'status': 'success', 'done': True})}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'error': str(exc), 'done': True})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@router.delete("/{model_name:path}")
async def delete_model(
    model_name: str,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    status_info = await ollama_client.check_status()
    if not status_info["running"]:
        raise HTTPException(status_code=503, detail="Ollama local runtime is not running.")
    try:
        await ollama_client.delete_model(model_name)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    row = db.query(LocalModel).filter_by(name=model_name).first()
    if row:
        row.is_installed = False
        row.runtime_status = "removed"
        db.commit()
    return {"ok": True, "deleted": model_name}


@router.post("/playground/run")
async def playground_run(
    payload: PlaygroundCompareRequest,
    user: User = Depends(get_current_user),
):
    status_info = await ollama_client.check_status()
    if not status_info["running"]:
        raise HTTPException(
            status_code=503,
            detail="Local Ollama runtime is not reachable. Start Ollama to run Playground experiments.",
        )

    messages = []
    if payload.system_prompt.strip():
        messages.append({"role": "system", "content": payload.system_prompt.strip()})
    messages.append({"role": "user", "content": payload.prompt})

    options = {
        "temperature": payload.temperature,
        "top_p": payload.top_p,
        "num_predict": payload.max_tokens,
        "num_ctx": payload.context_length,
    }

    async def stream():
        try:
            async for chunk in ollama_client.chat_stream(payload.model, messages, options):
                yield f"data: {json.dumps(chunk)}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'error': str(exc), 'done': True})}\n\n"

    return StreamingResponse(stream(), media_type="text/event-stream")
