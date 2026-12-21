from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as SASession

from backend.auth.dependencies import get_current_user
from backend.database.engine import get_db
from backend.database.models import Memory, MemoryEmbedding, ModelPreference, Project, User
from backend.rag.vector_store import (
    delete_memory_vector,
    search_memory_vectors,
    upsert_memory_vector,
)

router = APIRouter(prefix="/api/memories", tags=["memories"])

MEMORY_CATEGORIES = {
    "user_preferences",
    "personal_info",
    "conversation_summaries",
    "project_memory",
    "frequent_instructions",
    "knowledge_memory",
}


class MemoryCreateRequest(BaseModel):
    category: str = Field(default="user_preferences")
    title: str = Field(default="", max_length=160)
    content: str = Field(..., min_length=1, max_length=4000)
    project_id: str | None = None
    is_enabled: bool = True


class MemoryUpdateRequest(BaseModel):
    category: str | None = None
    title: str | None = Field(default=None, max_length=160)
    content: str | None = Field(default=None, min_length=1, max_length=4000)
    project_id: str | None = None
    is_enabled: bool | None = None


def _serialize_memory(m: Memory) -> dict:
    return {
        "id": m.id,
        "category": m.category,
        "title": m.title,
        "content": m.content,
        "project_id": m.project_id,
        "is_enabled": m.is_enabled,
        "created_at": m.created_at.isoformat(),
        "updated_at": m.updated_at.isoformat(),
    }


@router.get("")
def list_memories(
    category: str = "",
    project_id: str = "",
    q: str = "",
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    query = db.query(Memory).filter(Memory.user_id == user.id)
    if category:
        query = query.filter(Memory.category == category)
    if project_id:
        query = query.filter(Memory.project_id == project_id)
    rows = query.order_by(Memory.updated_at.desc()).all()
    if q.strip():
        needle = q.strip().lower()
        rows = [
            r for r in rows if needle in r.title.lower() or needle in r.content.lower()
        ]
    return {"memories": [_serialize_memory(r) for r in rows]}


@router.post("", status_code=201)
async def create_memory(
    payload: MemoryCreateRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    cat = payload.category if payload.category in MEMORY_CATEGORIES else "user_preferences"
    proj_id = None
    if payload.project_id:
        proj = db.query(Project).filter_by(id=payload.project_id, user_id=user.id).first()
        if not proj:
            raise HTTPException(status_code=404, detail="Project not found.")
        proj_id = proj.id

    mem = Memory(
        user_id=user.id,
        project_id=proj_id,
        category=cat,
        title=payload.title.strip() or payload.content.strip()[:60],
        content=payload.content.strip(),
        is_enabled=payload.is_enabled,
    )
    db.add(mem)
    db.flush()

    pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
    vec_id, model_used, dim = await upsert_memory_vector(
        user_id=user.id,
        memory_id=mem.id,
        content=f"{mem.title}: {mem.content}",
        category=mem.category,
        project_id=mem.project_id,
        preferred_embed_model=pref.embedding_model if pref else None,
    )
    db.add(
        MemoryEmbedding(
            memory_id=mem.id,
            user_id=user.id,
            vector_id=vec_id,
            embedding_model=model_used,
            dimensions=dim,
        )
    )
    db.commit()
    db.refresh(mem)
    return {"memory": _serialize_memory(mem)}


@router.patch("/{memory_id}")
async def update_memory(
    memory_id: str,
    payload: MemoryUpdateRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    mem = db.query(Memory).filter_by(id=memory_id, user_id=user.id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="Memory not found.")
    if payload.category is not None and payload.category in MEMORY_CATEGORIES:
        mem.category = payload.category
    if payload.title is not None:
        mem.title = payload.title.strip()
    if payload.content is not None:
        mem.content = payload.content.strip()
    if payload.is_enabled is not None:
        mem.is_enabled = payload.is_enabled

    if payload.content is not None or payload.title is not None:
        pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
        vec_id, model_used, dim = await upsert_memory_vector(
            user_id=user.id,
            memory_id=mem.id,
            content=f"{mem.title}: {mem.content}",
            category=mem.category,
            project_id=mem.project_id,
            preferred_embed_model=pref.embedding_model if pref else None,
        )
        if mem.embedding:
            mem.embedding.embedding_model = model_used
            mem.embedding.dimensions = dim
        else:
            db.add(
                MemoryEmbedding(
                    memory_id=mem.id,
                    user_id=user.id,
                    vector_id=vec_id,
                    embedding_model=model_used,
                    dimensions=dim,
                )
            )
    db.commit()
    db.refresh(mem)
    return {"memory": _serialize_memory(mem)}


@router.delete("/{memory_id}")
def delete_memory(
    memory_id: str,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    mem = db.query(Memory).filter_by(id=memory_id, user_id=user.id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="Memory not found.")
    delete_memory_vector(mem.id)
    db.delete(mem)
    db.commit()
    return {"ok": True}


@router.get("/semantic-search")
async def semantic_search(
    q: str,
    project_id: str | None = None,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
    hits = await search_memory_vectors(
        user_id=user.id,
        query=q,
        project_id=project_id,
        preferred_embed_model=pref.embedding_model if pref else None,
    )
    return {"matches": hits}
