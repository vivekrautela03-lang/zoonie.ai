from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
import json
import os
import shutil
import subprocess
from typing import Any

import psutil
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session as SASession

from backend.auth.dependencies import get_current_user
from backend.auth.security import decrypt_bytes, encrypt_bytes
from backend.config import (
    BACKUPS_DIR,
    CHROMA_DIR,
    DOCUMENTS_DIR,
    MODELS_STORAGE_DIR,
    SQLITE_DB_PATH,
    STORAGE_DIR,
)
from backend.database.engine import get_db
from backend.database.models import (
    AppSetting,
    Conversation,
    LibraryFile,
    Memory,
    Message,
    ModelPreference,
    Project,
    User,
    UserSetting,
)
from backend.models.ollama_client import ollama_client
from backend.rag.vector_store import check_chroma_health
from backend.services.web_service import is_internet_available

router = APIRouter(prefix="/api/system", tags=["system"])

RUNTIME_LOGS: deque[dict[str, str]] = deque(maxlen=200)


def log_event(level: str, component: str, message: str):
    RUNTIME_LOGS.appendleft(
        {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": level,
            "component": component,
            "message": message,
        }
    )


def _detect_gpu() -> dict[str, Any]:
    nvidia_smi = shutil.which("nvidia-smi")
    if not nvidia_smi:
        return {"available": False, "name": None, "utilization_percent": None, "memory_used_mb": None, "memory_total_mb": None}
    try:
        out = subprocess.check_output(
            [
                nvidia_smi,
                "--query-gpu=name,utilization.gpu,memory.used,memory.total",
                "--format=csv,noheader,nounits",
            ],
            stderr=subprocess.DEVNULL,
            timeout=3,
        ).decode("utf-8").strip()
        if out:
            parts = [p.strip() for p in out.splitlines()[0].split(",")]
            if len(parts) >= 4:
                return {
                    "available": True,
                    "name": parts[0],
                    "utilization_percent": float(parts[1]),
                    "memory_used_mb": float(parts[2]),
                    "memory_total_mb": float(parts[3]),
                }
    except Exception:
        pass
    return {"available": False, "name": None, "utilization_percent": None, "memory_used_mb": None, "memory_total_mb": None}


def _get_network_settings(db: SASession) -> dict[str, Any]:
    row = db.query(AppSetting).filter_by(key="network").first()
    if row:
        try:
            return json.loads(row.value_json)
        except Exception:
            pass
    return {"offline_mode": True, "allow_model_downloads": True, "allow_external": False}


@router.get("/connectivity")
async def check_connectivity():
    online = await is_internet_available()
    return {"internet_online": online}


@router.get("/init")
async def splash_initialization_status(db: SASession = Depends(get_db)):
    """Real initialization checks shown on Screen 01 (Splash Screen)."""
    db_ok = False
    db_detail = "Unavailable"
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
        db_detail = f"SQLite ready ({SQLITE_DB_PATH.name})"
    except Exception as exc:
        db_detail = str(exc)

    auth_ok = db_ok
    auth_detail = "Argon2id local auth service ready" if auth_ok else "Waiting for database"

    ollama_status = await ollama_client.check_status()
    installed_models: list[dict] = []
    if ollama_status["running"]:
        try:
            installed_models = await ollama_client.list_installed_models()
        except Exception:
            pass

    storage_ok = STORAGE_DIR.exists() and os.access(STORAGE_DIR, os.W_OK)
    disk = shutil.disk_usage(STORAGE_DIR)
    free_gb = round(disk.free / (1024**3), 1)

    checks = [
        {"id": "database", "label": "Database availability", "ok": db_ok, "detail": db_detail},
        {"id": "auth", "label": "Authentication service", "ok": auth_ok, "detail": auth_detail},
        {
            "id": "runtime",
            "label": "Local AI runtime (Ollama)",
            "ok": ollama_status["running"],
            "detail": (
                f"Ollama v{ollama_status['version']} online"
                if ollama_status["running"]
                else "Ollama not detected — start Ollama for local inference"
            ),
        },
        {
            "id": "models",
            "label": "Installed local models",
            "ok": len(installed_models) > 0,
            "detail": (
                f"{len(installed_models)} local model(s) ready"
                if installed_models
                else "No models installed yet (download in Model Manager)"
            ),
        },
        {
            "id": "storage",
            "label": "Local storage availability",
            "ok": storage_ok,
            "detail": f"{free_gb} GB free at {STORAGE_DIR.name}/",
        },
    ]

    return {
        "ready": db_ok and auth_ok and storage_ok,
        "checks": checks,
        "installed_model_count": len(installed_models),
        "offline_mode": _get_network_settings(db).get("offline_mode", True),
    }


@router.get("/dashboard")
async def system_dashboard(
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    cpu_percent = psutil.cpu_percent(interval=0.1)
    vm = psutil.virtual_memory()
    disk = shutil.disk_usage(STORAGE_DIR)
    gpu = _detect_gpu()

    ollama_status = await ollama_client.check_status()
    running_models = await ollama_client.get_running_models() if ollama_status["running"] else []
    installed_models = await ollama_client.list_installed_models() if ollama_status["running"] else []
    chroma_health = check_chroma_health()

    pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
    last_ai_msg = (
        db.query(Message)
        .filter_by(user_id=user.id, role="assistant")
        .order_by(Message.created_at.desc())
        .first()
    )
    last_tps = None
    if last_ai_msg:
        try:
            last_tps = json.loads(last_ai_msg.metadata_json or "{}").get("tokens_per_second")
        except Exception:
            pass

    db_size_bytes = SQLITE_DB_PATH.stat().st_size if SQLITE_DB_PATH.exists() else 0

    return {
        "hardware": {
            "cpu_percent": cpu_percent,
            "cpu_cores": psutil.cpu_count(logical=True),
            "ram_used_gb": round(vm.used / (1024**3), 2),
            "ram_total_gb": round(vm.total / (1024**3), 2),
            "ram_percent": vm.percent,
            "disk_used_gb": round(disk.used / (1024**3), 2),
            "disk_total_gb": round(disk.total / (1024**3), 2),
            "disk_free_gb": round(disk.free / (1024**3), 2),
            "disk_percent": round((disk.used / disk.total) * 100, 1) if disk.total else 0,
            "gpu": gpu,
        },
        "ai": {
            "ollama": ollama_status,
            "active_model": pref.default_model if pref else None,
            "loaded_models": [m.get("name") for m in running_models],
            "installed_count": len(installed_models),
            "last_tokens_per_second": last_tps,
        },
        "services": {
            "backend": {"healthy": True, "host": "127.0.0.1", "uptime_status": "running"},
            "database": {
                "healthy": True,
                "path": str(SQLITE_DB_PATH),
                "size_bytes": db_size_bytes,
                "user_conversations": db.query(Conversation).filter_by(user_id=user.id).count(),
                "user_messages": db.query(Message).filter_by(user_id=user.id).count(),
                "user_projects": db.query(Project).filter_by(user_id=user.id).count(),
                "user_files": db.query(LibraryFile).filter_by(user_id=user.id).count(),
                "user_memories": db.query(Memory).filter_by(user_id=user.id).count(),
            },
            "vector_db": chroma_health,
            "network": _get_network_settings(db),
        },
        "storage_paths": {
            "database": str(SQLITE_DB_PATH),
            "models": str(MODELS_STORAGE_DIR),
            "documents": str(DOCUMENTS_DIR),
            "backups": str(BACKUPS_DIR),
            "vector_db": str(CHROMA_DIR),
        },
    }


@router.get("/settings")
def get_all_settings(
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    setting = db.query(UserSetting).filter_by(user_id=user.id).first()
    if not setting:
        setting = UserSetting(user_id=user.id)
        db.add(setting)
        db.commit()
        db.refresh(setting)

    pref = db.query(ModelPreference).filter_by(user_id=user.id).first()

    def parse(raw: str) -> dict:
        try:
            return json.loads(raw or "{}")
        except Exception:
            return {}

    return {
        "general": parse(setting.general_json),
        "appearance": parse(setting.appearance_json),
        "ai_config": {
            **parse(setting.ai_config_json),
            "default_model": pref.default_model if pref else None,
            "temperature": pref.temperature if pref else 0.7,
            "top_p": pref.top_p if pref else 0.9,
            "max_tokens": pref.max_tokens if pref else 2048,
            "context_length": pref.context_length if pref else 8192,
            "system_prompt": pref.system_prompt if pref else "",
        },
        "memory": parse(setting.memory_json),
        "voice": parse(setting.voice_json),
        "privacy": parse(setting.privacy_json),
        "network": _get_network_settings(db),
        "storage": {
            "database_path": str(SQLITE_DB_PATH),
            "models_path": str(MODELS_STORAGE_DIR),
            "documents_path": str(DOCUMENTS_DIR),
            "backups_path": str(BACKUPS_DIR),
        },
    }


class SettingsUpdateRequest(BaseModel):
    category: str
    values: dict[str, Any]


@router.put("/settings")
def update_settings(
    payload: SettingsUpdateRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    if payload.category == "network":
        row = db.query(AppSetting).filter_by(key="network").first()
        current = _get_network_settings(db)
        current.update(payload.values)
        if row:
            row.value_json = json.dumps(current)
        else:
            db.add(AppSetting(key="network", value_json=json.dumps(current)))
        db.commit()
        log_event("INFO", "network", f"Network settings updated: offline_mode={current.get('offline_mode')}")
        return {"ok": True, "network": current}

    setting = db.query(UserSetting).filter_by(user_id=user.id).first()
    if not setting:
        setting = UserSetting(user_id=user.id)
        db.add(setting)

    col_map = {
        "general": "general_json",
        "appearance": "appearance_json",
        "ai_config": "ai_config_json",
        "memory": "memory_json",
        "voice": "voice_json",
        "privacy": "privacy_json",
    }
    col = col_map.get(payload.category)
    if not col:
        raise HTTPException(status_code=400, detail=f"Unknown settings category '{payload.category}'.")

    existing = json.loads(getattr(setting, col) or "{}")
    existing.update(payload.values)
    setattr(setting, col, json.dumps(existing))

    if payload.category == "ai_config":
        pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
        if not pref:
            pref = ModelPreference(user_id=user.id)
            db.add(pref)
        for field in ("default_model", "temperature", "top_p", "max_tokens", "context_length", "system_prompt"):
            if field in payload.values and payload.values[field] is not None:
                setattr(pref, field, payload.values[field])

    db.commit()
    return {"ok": True, payload.category: existing}


@router.get("/logs")
def get_runtime_logs(user: User = Depends(get_current_user)):
    return {"logs": list(RUNTIME_LOGS)}


def _build_user_export_dict(db: SASession, user: User) -> dict[str, Any]:
    convs = db.query(Conversation).filter_by(user_id=user.id).all()
    msgs = db.query(Message).filter_by(user_id=user.id).all()
    projs = db.query(Project).filter_by(user_id=user.id).all()
    mems = db.query(Memory).filter_by(user_id=user.id).all()
    files = db.query(LibraryFile).filter_by(user_id=user.id).all()

    return {
        "format": "zoonie-export-v1",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "user": {"username": user.username, "full_name": user.full_name, "email": user.email},
        "projects": [
            {
                "id": p.id,
                "name": p.name,
                "description": p.description,
                "custom_instructions": p.custom_instructions,
                "color": p.color,
            }
            for p in projs
        ],
        "conversations": [
            {
                "id": c.id,
                "project_id": c.project_id,
                "title": c.title,
                "model_name": c.model_name,
                "is_pinned": c.is_pinned,
                "is_archived": c.is_archived,
            }
            for c in convs
        ],
        "messages": [
            {
                "id": m.id,
                "conversation_id": m.conversation_id,
                "role": m.role,
                "content": m.content,
                "model_name": m.model_name,
                "created_at": m.created_at.isoformat(),
            }
            for m in msgs
        ],
        "memories": [
            {
                "id": m.id,
                "category": m.category,
                "title": m.title,
                "content": m.content,
                "is_enabled": m.is_enabled,
            }
            for m in mems
        ],
        "library_files": [
            {
                "id": f.id,
                "filename": f.filename,
                "folder": f.folder,
                "size_bytes": f.size_bytes,
            }
            for f in files
        ],
    }


@router.get("/export")
def export_user_data(
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    data = _build_user_export_dict(db, user)
    return Response(
        content=json.dumps(data, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="zoonie-{user.username}-export.json"'},
    )


class BackupRequest(BaseModel):
    passphrase: str = Field(..., min_length=6, max_length=128)


@router.post("/backup")
def create_encrypted_backup(
    payload: BackupRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    raw_json = json.dumps(_build_user_export_dict(db, user)).encode("utf-8")
    encrypted = encrypt_bytes(raw_json, payload.passphrase)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    backup_name = f"zoonie-{user.username}-{ts}.zbk"
    (BACKUPS_DIR / backup_name).write_bytes(encrypted)
    log_event("INFO", "backup", f"Created encrypted backup {backup_name}")
    return Response(
        content=encrypted,
        media_type="application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{backup_name}"'},
    )


@router.post("/restore")
async def restore_encrypted_backup(
    passphrase: str = Form(...),
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    blob = await file.read()
    try:
        plain = decrypt_bytes(blob, passphrase)
        bundle = json.loads(plain.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if bundle.get("format") != "zoonie-export-v1":
        raise HTTPException(status_code=400, detail="Unsupported ZOONIE backup format.")

    restored_projects = 0
    restored_convs = 0
    restored_mems = 0
    proj_map: dict[str, str] = {}

    for p in bundle.get("projects", []):
        new_p = Project(
            user_id=user.id,
            name=p["name"],
            description=p.get("description", ""),
            custom_instructions=p.get("custom_instructions", ""),
            color=p.get("color", "#5b5ce6"),
        )
        db.add(new_p)
        db.flush()
        proj_map[p["id"]] = new_p.id
        restored_projects += 1

    conv_map: dict[str, str] = {}
    for c in bundle.get("conversations", []):
        new_c = Conversation(
            user_id=user.id,
            project_id=proj_map.get(c.get("project_id")),
            title=c["title"],
            model_name=c.get("model_name"),
            is_pinned=bool(c.get("is_pinned", False)),
            is_archived=bool(c.get("is_archived", False)),
        )
        db.add(new_c)
        db.flush()
        conv_map[c["id"]] = new_c.id
        restored_convs += 1

    for m in bundle.get("messages", []):
        cid = conv_map.get(m["conversation_id"])
        if cid:
            db.add(
                Message(
                    conversation_id=cid,
                    user_id=user.id,
                    role=m["role"],
                    content=m["content"],
                    model_name=m.get("model_name"),
                )
            )

    for mem in bundle.get("memories", []):
        db.add(
            Memory(
                user_id=user.id,
                category=mem.get("category", "user_preferences"),
                title=mem.get("title", ""),
                content=mem["content"],
                is_enabled=bool(mem.get("is_enabled", True)),
            )
        )
        restored_mems += 1

    db.commit()
    log_event("INFO", "backup", f"Restored backup for {user.username}")
    return {
        "ok": True,
        "restored": {
            "projects": restored_projects,
            "conversations": restored_convs,
            "memories": restored_mems,
        },
    }
