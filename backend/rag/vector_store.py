from __future__ import annotations

import hashlib
import math
import re
from typing import Any
import chromadb
from backend.config import CHROMA_DIR
from backend.models.ollama_client import ollama_client

_client: chromadb.PersistentClient | None = None

TOKEN_RE = re.compile(r"[a-zA-Z0-9_]+")
FALLBACK_DIM = 384


def get_chroma_client() -> chromadb.PersistentClient:
    global _client
    if _client is None:
        CHROMA_DIR.mkdir(parents=True, exist_ok=True)
        _client = chromadb.PersistentClient(path=str(CHROMA_DIR))
    return _client


def check_chroma_health() -> dict[str, Any]:
    try:
        client = get_chroma_client()
        cols = client.list_collections()
        return {
            "healthy": True,
            "path": str(CHROMA_DIR),
            "collections": len(cols),
        }
    except Exception as exc:
        return {"healthy": False, "path": str(CHROMA_DIR), "error": str(exc)}


def _deterministic_local_embed(text: str, dim: int = FALLBACK_DIM) -> list[float]:
    """100% offline deterministic hashed token + bigram vector when no Ollama embedding model is installed."""
    vec = [0.0] * dim
    tokens = [t.lower() for t in TOKEN_RE.findall(text)]
    if not tokens:
        return vec
    features = list(tokens) + [f"{tokens[i]}_{tokens[i+1]}" for i in range(len(tokens) - 1)]
    for feat in features:
        h = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(h[:4], "little") % dim
        sign = 1.0 if (h[4] & 1) == 0 else -1.0
        vec[idx] += sign
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]


async def compute_embeddings(
    texts: list[str], preferred_model: str | None = None
) -> tuple[list[list[float]], str]:
    """Compute embeddings using an installed Ollama embedding model if available,
    otherwise fall back to deterministic local offline hashing (no internet required).
    Returns (vectors, model_label).
    """
    if preferred_model:
        try:
            vecs = await ollama_client.embed(preferred_model, texts)
            if vecs and len(vecs) == len(texts):
                return vecs, preferred_model
        except Exception:
            pass
    return [_deterministic_local_embed(t) for t in texts], "local-offline-hash-384"


def chunk_text(text: str, chunk_size: int = 850, overlap: int = 140) -> list[str]:
    cleaned = text.strip()
    if not cleaned:
        return []
    chunks: list[str] = []
    start = 0
    length = len(cleaned)
    while start < length:
        end = min(start + chunk_size, length)
        if end < length:
            # Prefer breaking on paragraph or sentence boundary
            boundary = max(cleaned.rfind("\n\n", start, end), cleaned.rfind(". ", start, end))
            if boundary > start + chunk_size // 2:
                end = boundary + 1
        part = cleaned[start:end].strip()
        if part:
            chunks.append(part)
        if end >= length:
            break
        start = max(end - overlap, start + 1)
    return chunks


def _doc_collection(dim_suffix: str):
    safe = re.sub(r"[^a-zA-Z0-9_-]", "_", dim_suffix)[:40]
    return get_chroma_client().get_or_create_collection(
        name=f"zoonie_docs_{safe}",
        metadata={"hnsw:space": "cosine"},
    )


def _memory_collection(dim_suffix: str):
    safe = re.sub(r"[^a-zA-Z0-9_-]", "_", dim_suffix)[:40]
    return get_chroma_client().get_or_create_collection(
        name=f"zoonie_mem_{safe}",
        metadata={"hnsw:space": "cosine"},
    )


async def index_document_chunks(
    user_id: str,
    file_id: str,
    filename: str,
    text: str,
    preferred_embed_model: str | None = None,
) -> tuple[int, str]:
    chunks = chunk_text(text)
    if not chunks:
        return 0, "none"

    vectors, model_used = await compute_embeddings(chunks, preferred_embed_model)
    dim = len(vectors[0])
    col = _doc_collection(f"d{dim}")

    ids = [f"{file_id}::chunk_{i}" for i in range(len(chunks))]
    metadatas = [
        {"user_id": user_id, "file_id": file_id, "filename": filename, "chunk_index": i}
        for i in range(len(chunks))
    ]
    col.upsert(ids=ids, embeddings=vectors, documents=chunks, metadatas=metadatas)
    return len(chunks), model_used


def delete_document_vectors(file_id: str) -> None:
    client = get_chroma_client()
    for col_info in client.list_collections():
        name = col_info.name if hasattr(col_info, "name") else str(col_info)
        if name.startswith("zoonie_docs_"):
            try:
                col = client.get_collection(name)
                col.delete(where={"file_id": file_id})
            except Exception:
                pass


async def retrieve_document_context(
    user_id: str,
    query: str,
    file_ids: list[str] | None = None,
    top_k: int = 4,
    preferred_embed_model: str | None = None,
) -> list[dict[str, Any]]:
    if not query.strip():
        return []
    client = get_chroma_client()
    results: list[dict[str, Any]] = []

    for col_info in client.list_collections():
        name = col_info.name if hasattr(col_info, "name") else str(col_info)
        if not name.startswith("zoonie_docs_"):
            continue
        col = client.get_collection(name)
        if col.count() == 0:
            continue
        dim_str = name.replace("zoonie_docs_d", "")
        use_model = preferred_embed_model if dim_str != str(FALLBACK_DIM) else None
        q_vecs, _ = await compute_embeddings([query], use_model)
        if str(len(q_vecs[0])) != dim_str:
            q_vecs = [_deterministic_local_embed(query)]
            if str(len(q_vecs[0])) != dim_str:
                continue

        where_filter: dict[str, Any]
        if file_ids:
            where_filter = {"$and": [{"user_id": user_id}, {"file_id": {"$in": file_ids}}]}
        else:
            where_filter = {"user_id": user_id}

        try:
            qr = col.query(query_embeddings=q_vecs, n_results=top_k, where=where_filter)
        except Exception:
            continue

        docs = (qr.get("documents") or [[]])[0]
        metas = (qr.get("metadatas") or [[]])[0]
        dists = (qr.get("distances") or [[]])[0]
        for doc, meta, dist in zip(docs, metas, dists):
            results.append(
                {
                    "file_id": meta.get("file_id"),
                    "filename": meta.get("filename"),
                    "chunk_index": meta.get("chunk_index"),
                    "content": doc,
                    "score": round(max(0.0, 1.0 - float(dist)), 4),
                }
            )

    results.sort(key=lambda r: r["score"], reverse=True)
    return results[:top_k]


async def upsert_memory_vector(
    user_id: str,
    memory_id: str,
    content: str,
    category: str,
    project_id: str | None = None,
    preferred_embed_model: str | None = None,
) -> tuple[str, str, int]:
    vecs, model_used = await compute_embeddings([content], preferred_embed_model)
    dim = len(vecs[0])
    col = _memory_collection(f"d{dim}")
    vector_id = f"mem::{memory_id}"
    meta = {
        "user_id": user_id,
        "memory_id": memory_id,
        "category": category,
        "project_id": project_id or "",
    }
    col.upsert(ids=[vector_id], embeddings=vecs, documents=[content], metadatas=[meta])
    return vector_id, model_used, dim


def delete_memory_vector(memory_id: str) -> None:
    client = get_chroma_client()
    for col_info in client.list_collections():
        name = col_info.name if hasattr(col_info, "name") else str(col_info)
        if name.startswith("zoonie_mem_"):
            try:
                client.get_collection(name).delete(ids=[f"mem::{memory_id}"])
            except Exception:
                pass


async def search_memory_vectors(
    user_id: str,
    query: str,
    project_id: str | None = None,
    top_k: int = 5,
    preferred_embed_model: str | None = None,
) -> list[dict[str, Any]]:
    if not query.strip():
        return []
    client = get_chroma_client()
    matches: list[dict[str, Any]] = []
    for col_info in client.list_collections():
        name = col_info.name if hasattr(col_info, "name") else str(col_info)
        if not name.startswith("zoonie_mem_"):
            continue
        col = client.get_collection(name)
        if col.count() == 0:
            continue
        dim_str = name.replace("zoonie_mem_d", "")
        use_model = preferred_embed_model if dim_str != str(FALLBACK_DIM) else None
        q_vecs, _ = await compute_embeddings([query], use_model)
        if str(len(q_vecs[0])) != dim_str:
            q_vecs = [_deterministic_local_embed(query)]
            if str(len(q_vecs[0])) != dim_str:
                continue

        where_filter: dict[str, Any] = {"user_id": user_id}
        if project_id:
            where_filter = {"$and": [{"user_id": user_id}, {"project_id": project_id}]}

        try:
            qr = col.query(query_embeddings=q_vecs, n_results=top_k, where=where_filter)
        except Exception:
            continue
        docs = (qr.get("documents") or [[]])[0]
        metas = (qr.get("metadatas") or [[]])[0]
        dists = (qr.get("distances") or [[]])[0]
        for doc, meta, dist in zip(docs, metas, dists):
            matches.append(
                {
                    "memory_id": meta.get("memory_id"),
                    "category": meta.get("category"),
                    "project_id": meta.get("project_id") or None,
                    "content": doc,
                    "score": round(max(0.0, 1.0 - float(dist)), 4),
                }
            )
    matches.sort(key=lambda m: m["score"], reverse=True)
    return matches[:top_k]
