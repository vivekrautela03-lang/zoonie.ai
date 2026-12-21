from __future__ import annotations

import mimetypes
from pathlib import Path
import re
import uuid
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as SASession

from backend.auth.dependencies import get_current_user
from backend.config import ALLOWED_EXTENSIONS, DOCUMENTS_DIR, MAX_UPLOAD_BYTES
from backend.database.engine import get_db
from backend.database.models import LibraryFile, ModelPreference, Project, ProjectFile, User
from backend.documents.extractor import extract_text_from_file
from backend.rag.vector_store import (
    delete_document_vectors,
    index_document_chunks,
    retrieve_document_context,
)

router = APIRouter(prefix="/api/library", tags=["library"])

SAFE_NAME_RE = re.compile(r"[^a-zA-Z0-9._\-\s()]")


class FileUpdateRequest(BaseModel):
    filename: str | None = Field(default=None, min_length=1, max_length=255)
    folder: str | None = Field(default=None, min_length=1, max_length=80)


class RagQueryRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=4000)
    file_ids: list[str] | None = None
    top_k: int = Field(default=4, ge=1, le=12)


def _user_doc_dir(user_id: str) -> Path:
    d = (DOCUMENTS_DIR / user_id).resolve()
    if not d.is_relative_to(DOCUMENTS_DIR.resolve()):
        raise HTTPException(status_code=400, detail="Invalid storage path.")
    d.mkdir(parents=True, exist_ok=True)
    return d


def _safe_file_path(user_id: str, stored_name: str) -> Path:
    base = _user_doc_dir(user_id)
    target = (base / stored_name).resolve()
    if not target.is_relative_to(base):
        raise HTTPException(status_code=400, detail="Path traversal blocked.")
    return target


def _serialize_file(f: LibraryFile, include_text: bool = False) -> dict:
    data = {
        "id": f.id,
        "filename": f.filename,
        "mime_type": f.mime_type,
        "file_ext": f.file_ext,
        "size_bytes": f.size_bytes,
        "chunk_count": f.chunk_count,
        "is_indexed": f.is_indexed,
        "embedding_model": f.embedding_model,
        "folder": f.folder,
        "created_at": f.created_at.isoformat(),
        "updated_at": f.updated_at.isoformat(),
        "preview": (f.extracted_text[:450] + ("..." if len(f.extracted_text) > 450 else ""))
        if f.extracted_text
        else "",
    }
    if include_text:
        data["extracted_text"] = f.extracted_text
    return data


@router.get("")
def list_files(
    q: str = "",
    folder: str = "",
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    query = db.query(LibraryFile).filter(LibraryFile.user_id == user.id)
    if folder:
        query = query.filter(LibraryFile.folder == folder)
    rows = query.order_by(LibraryFile.created_at.desc()).all()
    if q.strip():
        needle = q.strip().lower()
        rows = [
            r
            for r in rows
            if needle in r.filename.lower()
            or needle in r.folder.lower()
            or needle in (r.extracted_text or "").lower()
        ]
    return {"files": [_serialize_file(r) for r in rows]}


@router.post("/upload", status_code=201)
async def upload_file(
    file: UploadFile = File(...),
    folder: str = Form(default="General"),
    project_id: str | None = Form(default=None),
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    orig_name = Path(file.filename or "untitled.txt").name
    clean_name = SAFE_NAME_RE.sub("_", orig_name).strip() or "document.txt"
    ext = Path(clean_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '{ext}'. Supported: PDF, DOCX, TXT, CSV, XLSX, MD, Images.",
        )

    raw = await file.read()
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds the {MAX_UPLOAD_BYTES // (1024 * 1024)} MB local upload limit.",
        )

    stored_name = f"{uuid.uuid4()}{ext}"
    dest = _safe_file_path(user.id, stored_name)
    dest.write_bytes(raw)

    try:
        extracted_text = extract_text_from_file(dest, ext)
    except Exception as exc:
        extracted_text = f"[Extraction warning: {exc}]"

    mime = file.content_type or mimetypes.guess_type(clean_name)[0] or "application/octet-stream"
    record = LibraryFile(
        user_id=user.id,
        filename=clean_name,
        stored_name=stored_name,
        mime_type=mime,
        file_ext=ext,
        size_bytes=len(raw),
        extracted_text=extracted_text,
        folder=folder.strip()[:80] or "General",
    )
    db.add(record)
    db.flush()

    pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
    embed_model = pref.embedding_model if pref else None

    if extracted_text.strip():
        chunks, used_model = await index_document_chunks(
            user_id=user.id,
            file_id=record.id,
            filename=record.filename,
            text=extracted_text,
            preferred_embed_model=embed_model,
        )
        record.chunk_count = chunks
        record.is_indexed = chunks > 0
        record.embedding_model = used_model

    if project_id:
        proj = db.query(Project).filter_by(id=project_id, user_id=user.id).first()
        if proj:
            db.add(ProjectFile(project_id=proj.id, library_file_id=record.id, user_id=user.id))

    db.commit()
    db.refresh(record)
    return {"file": _serialize_file(record, include_text=True)}


@router.get("/{file_id}")
def get_file(
    file_id: str,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    rec = db.query(LibraryFile).filter_by(id=file_id, user_id=user.id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="File not found.")
    return {"file": _serialize_file(rec, include_text=True)}


@router.get("/{file_id}/raw")
def download_raw_file(
    file_id: str,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    rec = db.query(LibraryFile).filter_by(id=file_id, user_id=user.id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="File not found.")
    path = _safe_file_path(user.id, rec.stored_name)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Stored file missing on disk.")
    return FileResponse(path=str(path), media_type=rec.mime_type, filename=rec.filename)


@router.patch("/{file_id}")
def update_file(
    file_id: str,
    payload: FileUpdateRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    rec = db.query(LibraryFile).filter_by(id=file_id, user_id=user.id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="File not found.")
    if payload.filename is not None:
        clean = SAFE_NAME_RE.sub("_", Path(payload.filename).name).strip()
        if clean:
            rec.filename = clean
    if payload.folder is not None:
        rec.folder = payload.folder.strip()[:80] or "General"
    db.commit()
    db.refresh(rec)
    return {"file": _serialize_file(rec)}


@router.delete("/{file_id}")
def delete_file(
    file_id: str,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    rec = db.query(LibraryFile).filter_by(id=file_id, user_id=user.id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="File not found.")
    path = _safe_file_path(user.id, rec.stored_name)
    if path.exists():
        path.unlink(missing_ok=True)
    delete_document_vectors(rec.id)
    db.delete(rec)
    db.commit()
    return {"ok": True}


@router.post("/search-rag")
async def search_rag(
    payload: RagQueryRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
    hits = await retrieve_document_context(
        user_id=user.id,
        query=payload.query,
        file_ids=payload.file_ids,
        top_k=payload.top_k,
        preferred_embed_model=pref.embedding_model if pref else None,
    )
    return {"matches": hits}
