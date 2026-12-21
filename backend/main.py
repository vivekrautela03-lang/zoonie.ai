from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

from backend.config import HOST, PORT
from backend.database.migrations import run_migrations
from backend.models.ollama_client import ollama_client
from backend.auth.router import router as auth_router
from backend.chat.router import router as chat_router
from backend.code_studio.router import router as code_studio_router
from backend.documents.router import router as documents_router
from backend.downloads.router import router as downloads_router
from backend.media.router import router as media_router
from backend.memory.router import router as memory_router
from backend.models.router import router as models_router
from backend.projects.router import router as projects_router
from backend.system.router import log_event, router as system_router
from backend.tools.router import router as tools_router
from backend.voice.router import router as voice_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    applied = run_migrations()
    log_event(
        "INFO",
        "startup",
        f"ZOONIE backend started on http://{HOST}:{PORT} (migrations applied: {applied or 'up-to-date'})",
    )
    asyncio.create_task(ollama_client.warmup_default_model())
    yield
    log_event("INFO", "shutdown", "ZOONIE backend shutting down cleanly")


app = FastAPI(
    title="ZOONIE Local AI Backend",
    version="1.0.0",
    description="Offline-first personal AI assistant local backend.",
    lifespan=lifespan,
)

# Allow localhost, Electron, and the live ZOONIE Vercel site to talk to the user's local 127.0.0.1 backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
        "https://zoonieai.vercel.app",
        "app://zoonie",
    ],
    allow_origin_regex=r"^https://zoonie[a-z0-9-]*\.vercel\.app$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    allow_private_network=True,
)

app.include_router(auth_router)
app.include_router(chat_router)
app.include_router(code_studio_router)
app.include_router(media_router)
app.include_router(models_router)
app.include_router(projects_router)
app.include_router(documents_router)
app.include_router(downloads_router)
app.include_router(memory_router)
app.include_router(voice_router)
app.include_router(tools_router)
app.include_router(system_router)


@app.get("/api/health")
def health():
    return {"status": "ok", "app": "ZOONIE", "offline_first": True}


if __name__ == "__main__":
    uvicorn.run("backend.main:app", host=HOST, port=PORT, reload=False)
