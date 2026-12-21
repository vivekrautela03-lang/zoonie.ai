from __future__ import annotations

import json
import socket
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, StreamingResponse

from backend.config import STORAGE_DIR
from backend.models.ollama_client import ollama_client

DOWNLOADS_DIR = STORAGE_DIR / "downloads"
MANIFEST_PATH = DOWNLOADS_DIR / "manifest.json"

CORE_MODEL_BUNDLE = [
    {"name": "llama3.2:3b", "role": "Everyday writing & voice", "size": "2.0 GB"},
    {"name": "qwen2.5-coder:3b", "role": "Code Studio & file edits", "size": "1.9 GB"},
    {"name": "qwen3.5:4b", "role": "Deep analysis & research", "size": "3.3 GB"},
    {"name": "deepseek-r1:1.5b", "role": "Step-by-step problem solving", "size": "1.1 GB"},
    {"name": "moondream:latest", "role": "Reading photos & screenshots", "size": "1.7 GB"},
    {"name": "nomic-embed-text:latest", "role": "Searching your PDFs & notes", "size": "0.3 GB"},
]

router = APIRouter(prefix="/api/downloads", tags=["downloads"])


def _detect_lan_ip() -> str | None:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.5)
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
        s.close()
        if ip and not ip.startswith("127."):
            return ip
    except Exception:
        pass
    return None


@router.get("/catalog")
async def get_download_catalog():
    data: dict[str, Any] = {"version": "1.0.0", "packages": [], "core_models": CORE_MODEL_BUNDLE}
    if MANIFEST_PATH.exists():
        data = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        for pkg in data.get("packages", []):
            pkg["download_url"] = f"/api/downloads/file/{pkg['filename']}"

    runtime = await ollama_client.check_status()
    installed_names: set[str] = set()
    if runtime.get("running"):
        try:
            all_installed = await ollama_client.list_installed_models()
            installed_names = {m["name"] for m in all_installed}
        except Exception:
            installed_names = set()

    bundle_status = []
    for item in data.get("core_models", CORE_MODEL_BUNDLE):
        mname = item["name"]
        base = mname.split(":")[0]
        is_ready = mname in installed_names or any(
            n == mname or (mname.endswith(":latest") and n.split(":")[0] == base)
            for n in installed_names
        )
        bundle_status.append({**item, "installed": is_ready})

    data["lan_ip"] = _detect_lan_ip()
    data["local_setup"] = {
        "ollama_running": bool(runtime.get("running")),
        "ollama_version": runtime.get("version"),
        "installed_count": sum(1 for x in bundle_status if x["installed"]),
        "total_count": len(bundle_status),
        "models": bundle_status,
    }
    return data


@router.post("/install-models")
async def install_all_core_models():
    """
    One-click automatic setup endpoint: streams live progress while installing
    every missing core local model via Ollama so users never have to run CLI commands.
    """
    runtime = await ollama_client.check_status(force=True)
    if not runtime.get("running"):
        raise HTTPException(
            status_code=503,
            detail="Local Ollama runtime is not running yet. Run the desktop installer to install and start Ollama automatically.",
        )

    async def event_stream():
        try:
            all_installed = await ollama_client.list_installed_models()
            installed_names = {m["name"] for m in all_installed}
        except Exception:
            installed_names = set()

        total = len(CORE_MODEL_BUNDLE)
        done_count = 0

        for idx, item in enumerate(CORE_MODEL_BUNDLE, start=1):
            mname = item["name"]
            base = mname.split(":")[0]
            already = mname in installed_names or any(
                n == mname or (mname.endswith(":latest") and n.split(":")[0] == base)
                for n in installed_names
            )
            if already:
                done_count += 1
                yield f"data: {json.dumps({'type': 'model_ready', 'index': idx, 'total': total, 'model': mname, 'status': 'already_installed'})}\n\n"
                continue

            yield f"data: {json.dumps({'type': 'model_start', 'index': idx, 'total': total, 'model': mname})}\n\n"
            try:
                async for prog in ollama_client.pull_model_stream(mname):
                    pct = None
                    if prog.get("completed") and prog.get("total"):
                        pct = round(prog["completed"] / prog["total"] * 100, 1)
                    yield f"data: {json.dumps({'type': 'progress', 'index': idx, 'total': total, 'model': mname, 'status': prog.get('status', 'downloading'), 'percent': pct})}\n\n"
                done_count += 1
                ollama_client.invalidate_cache()
                yield f"data: {json.dumps({'type': 'model_ready', 'index': idx, 'total': total, 'model': mname, 'status': 'installed'})}\n\n"
            except Exception as exc:
                yield f"data: {json.dumps({'type': 'model_error', 'index': idx, 'total': total, 'model': mname, 'error': str(exc)})}\n\n"

        await ollama_client.warmup_default_model()
        yield f"data: {json.dumps({'type': 'done', 'installed_count': done_count, 'total': total})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@router.get("/file/{filename}")
def download_package(filename: str):
    safe = Path(filename).name
    if safe != filename or safe.startswith("."):
        raise HTTPException(status_code=400, detail="Invalid filename.")
    target = (DOWNLOADS_DIR / safe).resolve()
    if not target.is_relative_to(DOWNLOADS_DIR.resolve()) or not target.is_file():
        raise HTTPException(status_code=404, detail="Download package not found.")

    if safe.endswith(".apk"):
        media_type = "application/vnd.android.package-archive"
    elif safe.endswith(".mobileconfig"):
        media_type = "application/x-apple-aspen-config"
    elif safe.endswith(".exe"):
        media_type = "application/octet-stream"
    elif safe.endswith(".tar.gz"):
        media_type = "application/gzip"
    else:
        media_type = "application/zip"
    return FileResponse(
        path=str(target),
        media_type=media_type,
        filename=safe,
        headers={"Content-Disposition": f'attachment; filename="{safe}"'},
    )
