from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as SASession

from backend.auth.dependencies import get_current_user
from backend.database.engine import get_db
from backend.database.models import Conversation, LibraryFile, Memory, Project, ProjectFile, User

router = APIRouter(prefix="/api/projects", tags=["projects"])


class ProjectCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str = Field(default="", max_length=1000)
    custom_instructions: str = Field(default="", max_length=8000)
    color: str = Field(default="#5b5ce6", max_length=32)
    icon: str = Field(default="folder", max_length=32)


class ProjectUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    custom_instructions: str | None = Field(default=None, max_length=8000)
    color: str | None = Field(default=None, max_length=32)
    icon: str | None = Field(default=None, max_length=32)


class AttachFileRequest(BaseModel):
    library_file_id: str


def _serialize_project(db: SASession, p: Project) -> dict:
    conv_count = db.query(Conversation).filter_by(project_id=p.id, user_id=p.user_id).count()
    file_count = db.query(ProjectFile).filter_by(project_id=p.id, user_id=p.user_id).count()
    mem_count = db.query(Memory).filter_by(project_id=p.id, user_id=p.user_id).count()
    return {
        "id": p.id,
        "name": p.name,
        "description": p.description,
        "custom_instructions": p.custom_instructions,
        "color": p.color,
        "icon": p.icon,
        "conversation_count": conv_count,
        "file_count": file_count,
        "memory_count": mem_count,
        "created_at": p.created_at.isoformat(),
        "updated_at": p.updated_at.isoformat(),
    }


@router.get("")
def list_projects(
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    rows = (
        db.query(Project)
        .filter(Project.user_id == user.id)
        .order_by(Project.updated_at.desc())
        .all()
    )
    return {"projects": [_serialize_project(db, p) for p in rows]}


@router.post("", status_code=201)
def create_project(
    payload: ProjectCreateRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    p = Project(
        user_id=user.id,
        name=payload.name.strip(),
        description=payload.description.strip(),
        custom_instructions=payload.custom_instructions.strip(),
        color=payload.color,
        icon=payload.icon,
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    return {"project": _serialize_project(db, p)}


@router.get("/{project_id}")
def get_project(
    project_id: str,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    p = db.query(Project).filter_by(id=project_id, user_id=user.id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found.")

    links = db.query(ProjectFile).filter_by(project_id=p.id, user_id=user.id).all()
    files = []
    for link in links:
        lf = db.query(LibraryFile).filter_by(id=link.library_file_id, user_id=user.id).first()
        if lf:
            files.append(
                {
                    "id": lf.id,
                    "filename": lf.filename,
                    "file_ext": lf.file_ext,
                    "size_bytes": lf.size_bytes,
                    "chunk_count": lf.chunk_count,
                    "is_indexed": lf.is_indexed,
                }
            )

    convs = (
        db.query(Conversation)
        .filter_by(project_id=p.id, user_id=user.id, is_archived=False)
        .order_by(Conversation.updated_at.desc())
        .all()
    )
    mems = (
        db.query(Memory)
        .filter_by(project_id=p.id, user_id=user.id)
        .order_by(Memory.updated_at.desc())
        .all()
    )
    return {
        "project": _serialize_project(db, p),
        "files": files,
        "conversations": [
            {
                "id": c.id,
                "title": c.title,
                "model_name": c.model_name,
                "updated_at": c.updated_at.isoformat(),
            }
            for c in convs
        ],
        "memories": [
            {
                "id": m.id,
                "title": m.title,
                "content": m.content,
                "category": m.category,
                "is_enabled": m.is_enabled,
            }
            for m in mems
        ],
    }


@router.patch("/{project_id}")
def update_project(
    project_id: str,
    payload: ProjectUpdateRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    p = db.query(Project).filter_by(id=project_id, user_id=user.id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found.")
    for field in ("name", "description", "custom_instructions", "color", "icon"):
        val = getattr(payload, field)
        if val is not None:
            setattr(p, field, val.strip() if isinstance(val, str) else val)
    db.commit()
    db.refresh(p)
    return {"project": _serialize_project(db, p)}


@router.delete("/{project_id}")
def delete_project(
    project_id: str,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    p = db.query(Project).filter_by(id=project_id, user_id=user.id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found.")
    db.delete(p)
    db.commit()
    return {"ok": True}


@router.post("/{project_id}/files")
def attach_file_to_project(
    project_id: str,
    payload: AttachFileRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    p = db.query(Project).filter_by(id=project_id, user_id=user.id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found.")
    lf = db.query(LibraryFile).filter_by(id=payload.library_file_id, user_id=user.id).first()
    if not lf:
        raise HTTPException(status_code=404, detail="Library file not found.")
    existing = (
        db.query(ProjectFile)
        .filter_by(project_id=p.id, library_file_id=lf.id, user_id=user.id)
        .first()
    )
    if not existing:
        db.add(ProjectFile(project_id=p.id, library_file_id=lf.id, user_id=user.id))
        db.commit()
    return {"ok": True}


@router.delete("/{project_id}/files/{file_id}")
def detach_file_from_project(
    project_id: str,
    file_id: str,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    link = (
        db.query(ProjectFile)
        .filter_by(project_id=project_id, library_file_id=file_id, user_id=user.id)
        .first()
    )
    if not link:
        raise HTTPException(status_code=404, detail="File not attached to this project.")
    db.delete(link)
    db.commit()
    return {"ok": True}
