from __future__ import annotations

import asyncio
import difflib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from typing import Any
import uuid

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as SASession

from backend.auth.dependencies import get_current_user
from backend.config import WORKSPACES_DIR
from backend.database.engine import get_db
from backend.database.models import ModelPreference, User
from backend.models.ollama_client import ollama_client

router = APIRouter(prefix="/api/code-studio", tags=["code-studio"])

SAFE_WS_RE = re.compile(r"^[a-zA-Z0-9_-]{1,48}$")
FILE_BLOCK_RE = re.compile(
    r"<<<FILE:\s*([^\n>]+?)\s*>>>\s*(?:```[a-zA-Z0-9_-]*\n)?(.*?)(?:\n```)?\s*<<<END_FILE>>>",
    re.DOTALL,
)
CMD_BLOCK_RE = re.compile(r"<<<CMD:\s*([^\n>]+?)\s*>>>")
STEP_BLOCK_RE = re.compile(r"<<<STEP:\s*([^\n>]+?)\s*>>>")

IGNORED_DIRS = {
    "node_modules",
    ".git",
    ".venv",
    "venv",
    "__pycache__",
    ".next",
    "dist",
    "build",
    ".pytest_cache",
}

FORBIDDEN_SYSTEM_PREFIXES = (
    "c:\\windows",
    "c:\\program files",
    "c:\\program files (x86)",
    "c:\\programdata",
)

# Active streaming command processes keyed by run_id -> (user_id, subprocess.Popen)
_ACTIVE_RUNS: dict[str, tuple[str, subprocess.Popen[str]]] = {}


def _user_ws_root(user_id: str) -> Path:
    root = (WORKSPACES_DIR / user_id).resolve()
    if not root.is_relative_to(WORKSPACES_DIR.resolve()):
        raise HTTPException(status_code=400, detail="Invalid workspace root.")
    root.mkdir(parents=True, exist_ok=True)
    return root


def _safe_ws_dir(user_id: str, workspace: str) -> Path:
    ws_clean = workspace.strip()
    if not SAFE_WS_RE.match(ws_clean):
        raise HTTPException(
            status_code=400,
            detail="Workspace name may only contain letters, numbers, hyphens, and underscores.",
        )
    root = _user_ws_root(user_id)
    target = (root / ws_clean).resolve()
    if not target.is_relative_to(root):
        raise HTTPException(status_code=400, detail="Path traversal blocked.")
    target.mkdir(parents=True, exist_ok=True)
    return target


def _resolve_project_dir(
    user_id: str,
    workspace: str | None = None,
    local_path: str | None = None,
    create_if_missing: bool = False,
) -> Path:
    if local_path and local_path.strip():
        raw = local_path.strip().strip('"').strip("'")
        p = Path(raw).expanduser().resolve()
        low = str(p).lower()
        if p == p.anchor or str(p) == p.anchor or len(p.parts) <= 1:
            raise HTTPException(
                status_code=400,
                detail="Cannot open a drive root directly. Please choose a subfolder (e.g. D:\\my-app).",
            )
        for forbidden in FORBIDDEN_SYSTEM_PREFIXES:
            if low == forbidden or low.startswith(forbidden + "\\"):
                raise HTTPException(status_code=403, detail="Protected OS system folder cannot be modified.")
        if create_if_missing:
            p.mkdir(parents=True, exist_ok=True)
        if not p.exists() or not p.is_dir():
            raise HTTPException(status_code=404, detail=f"Folder does not exist on PC: {p}")
        return p

    if workspace:
        return _safe_ws_dir(user_id, workspace)
    return _safe_ws_dir(user_id, _ensure_default_workspace(user_id))


def _safe_file(project_dir: Path, rel_path: str) -> Path:
    cleaned = rel_path.strip().lstrip("/\\").replace("\\", "/")
    if not cleaned or ".." in Path(cleaned).parts:
        raise HTTPException(status_code=400, detail="Invalid relative file path.")
    target = (project_dir / cleaned).resolve()
    if not target.is_relative_to(project_dir.resolve()):
        raise HTTPException(status_code=400, detail="Path traversal blocked outside active folder.")
    return target


def _ensure_default_workspace(user_id: str) -> str:
    root = _user_ws_root(user_id)
    existing = [p.name for p in root.iterdir() if p.is_dir()]
    if existing:
        return sorted(existing)[0]
    starter = _safe_ws_dir(user_id, "starter-app")
    (starter / "index.html").write_text(
        """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ZOONIE Code Studio</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0f1015; color: #f3f4f6; }
    .card { max-width: 460px; padding: 32px; border-radius: 20px; background: #171921; border: 1px solid rgba(255,255,255,0.1); text-align: center; }
    h1 { margin: 0 0 8px; font-size: 24px; }
    p { margin: 0; color: #9ca3af; font-size: 14px; line-height: 1.6; }
    button { margin-top: 20px; padding: 10px 20px; border-radius: 999px; border: 0; background: #6366f1; color: white; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>ZOONIE Code Studio</h1>
    <p>Open any folder on your PC, review diffs before writing, install packages, and run code with Ask-to-Continue approvals.</p>
    <button onclick="this.textContent='Running Live on Your PC!'">Test Interactive Preview</button>
  </div>
</body>
</html>
""",
        encoding="utf-8",
    )
    (starter / "main.py").write_text(
        'def greet(name: str) -> str:\n    return f"Hello {name} from ZOONIE Code Studio!"\n\nif __name__ == "__main__":\n    print(greet("Developer"))\n',
        encoding="utf-8",
    )
    return "starter-app"


def _scan_files(project_dir: Path, max_files: int = 350) -> list[dict[str, Any]]:
    files: list[dict[str, Any]] = []
    for root, dirs, filenames in os.walk(project_dir):
        dirs[:] = sorted([d for d in dirs if d not in IGNORED_DIRS and not d.startswith(".")])
        for fn in sorted(filenames):
            p = Path(root) / fn
            try:
                rel = p.relative_to(project_dir).as_posix()
                files.append({"path": rel, "size_bytes": p.stat().st_size, "ext": p.suffix.lower()})
                if len(files) >= max_files:
                    return files
            except Exception:
                continue
    return files


def _build_unified_diff(path: str, old_text: str, new_text: str) -> str:
    diff_lines = list(
        difflib.unified_diff(
            old_text.splitlines(),
            new_text.splitlines(),
            fromfile=f"a/{path}",
            tofile=f"b/{path}",
            lineterm="",
            n=2,
        )
    )
    return "\n".join(diff_lines[:180])


def _normalize_win_command(cmd_str: str) -> str:
    if os.name == "nt":
        cmd_str = re.sub(r"(^|[;&|\s])npm(\s+)", r"\1npm.cmd\2", cmd_str)
        cmd_str = re.sub(r"(^|[;&|\s])npx(\s+)", r"\1npx.cmd\2", cmd_str)
    return cmd_str


def _guard_command(cmd_str: str) -> None:
    low = cmd_str.lower()
    if any(bad in low for bad in ("format c:", "rm -rf /", "del /s /q c:\\", "rd /s /q c:\\")):
        raise HTTPException(status_code=403, detail="Destructive system-wide command blocked for safety.")


class WorkspaceCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=48)


class FolderOpenRequest(BaseModel):
    local_path: str = Field(..., min_length=3, max_length=500)
    create_if_missing: bool = True


class MkdirRequest(BaseModel):
    workspace: str | None = None
    local_path: str | None = None
    rel_dir: str = Field(..., min_length=1, max_length=200)


class RenameFileRequest(BaseModel):
    workspace: str | None = None
    local_path: str | None = None
    old_path: str = Field(..., min_length=1, max_length=260)
    new_path: str = Field(..., min_length=1, max_length=260)


class FileWriteRequest(BaseModel):
    path: str = Field(..., min_length=1, max_length=260)
    content: str = ""
    local_path: str | None = None


class BatchApplyRequest(BaseModel):
    workspace: str | None = None
    local_path: str | None = None
    files: list[dict[str, str]]


class AgentMessageTurn(BaseModel):
    role: str
    content: str


class AgentCodeRequest(BaseModel):
    workspace: str | None = None
    local_path: str | None = None
    prompt: str = Field(..., min_length=1, max_length=16000)
    history: list[AgentMessageTurn] = Field(default_factory=list)
    active_file: str | None = None
    model: str | None = None
    auto_apply: bool = False


class RunCodeRequest(BaseModel):
    workspace: str | None = None
    local_path: str | None = None
    file_path: str


class ExecCommandRequest(BaseModel):
    workspace: str | None = None
    local_path: str | None = None
    command: str = Field(..., min_length=1, max_length=1500)
    timeout_sec: int = Field(default=120, ge=5, le=600)


@router.get("/workspaces")
def list_workspaces(user: User = Depends(get_current_user)):
    default_ws = _ensure_default_workspace(user.id)
    root = _user_ws_root(user.id)
    items = sorted([p.name for p in root.iterdir() if p.is_dir()])
    desktop_dir = Path.home() / "Desktop"
    return {
        "workspaces": items,
        "default": default_ws,
        "default_path": str((root / default_ws).resolve()),
        "suggested_pc_paths": [
            str(desktop_dir / "zoonie-project"),
            "D:\\zoonie-projects\\my-app",
        ],
    }


@router.post("/workspaces", status_code=201)
def create_workspace(payload: WorkspaceCreateRequest, user: User = Depends(get_current_user)):
    ws = _safe_ws_dir(user.id, payload.name)
    if not any(ws.iterdir()):
        (ws / "README.md").write_text(f"# {ws.name}\n\nCreated in ZOONIE Code Studio.\n", encoding="utf-8")
    return {"workspace": ws.name, "path": str(ws)}


@router.post("/browse-folder")
async def browse_native_pc_folder(user: User = Depends(get_current_user)):
    """Open native Windows FolderBrowserDialog so the user can pick any folder on their PC."""
    if os.name != "nt":
        raise HTTPException(status_code=501, detail="Native folder dialog is currently Windows-only; enter path manually.")

    ps_script = (
        "Add-Type -AssemblyName System.Windows.Forms; "
        "$d = New-Object System.Windows.Forms.FolderBrowserDialog; "
        "$d.Description = 'Select a project folder for ZOONIE Code Studio'; "
        "$d.ShowNewFolderButton = $true; "
        "$top = New-Object System.Windows.Forms.Form; $top.TopMost = $true; "
        "if ($d.ShowDialog($top) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }"
    )

    def _pick() -> str:
        proc = subprocess.run(
            ["powershell.exe", "-NoProfile", "-STA", "-Command", ps_script],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=90,
        )
        return proc.stdout.strip()

    try:
        chosen = await asyncio.to_thread(_pick)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not open folder picker: {exc}")

    if not chosen:
        return {"cancelled": True, "local_path": None}

    p = _resolve_project_dir(user.id, local_path=chosen, create_if_missing=False)
    return {"cancelled": False, "local_path": str(p), "name": p.name, "files": _scan_files(p)}


@router.post("/pc-folder")
def open_or_create_pc_folder(payload: FolderOpenRequest, user: User = Depends(get_current_user)):
    p = _resolve_project_dir(user.id, local_path=payload.local_path, create_if_missing=payload.create_if_missing)
    return {"local_path": str(p), "name": p.name, "files": _scan_files(p)}


@router.post("/mkdir")
def create_project_folder(payload: MkdirRequest, user: User = Depends(get_current_user)):
    p = _resolve_project_dir(user.id, workspace=payload.workspace, local_path=payload.local_path, create_if_missing=True)
    target = _safe_file(p, payload.rel_dir)
    target.mkdir(parents=True, exist_ok=True)
    return {"ok": True, "path": target.relative_to(p).as_posix()}


@router.post("/rename")
def rename_project_file(payload: RenameFileRequest, user: User = Depends(get_current_user)):
    p = _resolve_project_dir(user.id, workspace=payload.workspace, local_path=payload.local_path)
    src = _safe_file(p, payload.old_path)
    dst = _safe_file(p, payload.new_path)
    if not src.exists():
        raise HTTPException(status_code=404, detail="Source file not found.")
    dst.parent.mkdir(parents=True, exist_ok=True)
    src.rename(dst)
    return {"ok": True, "new_path": dst.relative_to(p).as_posix()}


@router.get("/search")
def search_project_files(
    q: str,
    workspace: str | None = None,
    local_path: str | None = None,
    user: User = Depends(get_current_user),
):
    needle = q.strip().lower()
    if not needle:
        return {"matches": []}
    p = _resolve_project_dir(user.id, workspace=workspace, local_path=local_path)
    matches: list[dict[str, Any]] = []
    for finfo in _scan_files(p, max_files=250):
        if finfo["size_bytes"] > 512_000:
            continue
        fp = _safe_file(p, finfo["path"])
        try:
            lines = fp.read_text(encoding="utf-8", errors="ignore").splitlines()
        except Exception:
            continue
        for idx, line in enumerate(lines, start=1):
            if needle in line.lower():
                matches.append({"path": finfo["path"], "line": idx, "text": line.strip()[:160]})
                if len(matches) >= 80:
                    return {"matches": matches}
    return {"matches": matches}


@router.get("/files")
def list_project_files(
    workspace: str | None = None,
    local_path: str | None = None,
    user: User = Depends(get_current_user),
):
    p = _resolve_project_dir(user.id, workspace=workspace, local_path=local_path)
    return {"path": str(p), "name": p.name, "files": _scan_files(p)}


@router.get("/workspaces/{workspace}/files")
def list_workspace_files(workspace: str, user: User = Depends(get_current_user)):
    ws = _safe_ws_dir(user.id, workspace)
    return {"workspace": ws.name, "path": str(ws), "files": _scan_files(ws)}


@router.get("/file")
def read_project_file(
    path: str,
    workspace: str | None = None,
    local_path: str | None = None,
    user: User = Depends(get_current_user),
):
    p = _resolve_project_dir(user.id, workspace=workspace, local_path=local_path)
    target = _safe_file(p, path)
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="File not found.")
    return {
        "path": target.relative_to(p).as_posix(),
        "absolute_path": str(target),
        "content": target.read_text(encoding="utf-8", errors="replace"),
    }


@router.get("/workspaces/{workspace}/file")
def read_workspace_file(workspace: str, path: str, user: User = Depends(get_current_user)):
    ws = _safe_ws_dir(user.id, workspace)
    target = _safe_file(ws, path)
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="File not found.")
    return {"path": target.relative_to(ws).as_posix(), "content": target.read_text(encoding="utf-8", errors="replace")}


@router.put("/file")
def write_project_file(
    payload: FileWriteRequest,
    workspace: str | None = None,
    user: User = Depends(get_current_user),
):
    p = _resolve_project_dir(user.id, workspace=workspace, local_path=payload.local_path, create_if_missing=True)
    target = _safe_file(p, payload.path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(payload.content, encoding="utf-8")
    return {"ok": True, "path": target.relative_to(p).as_posix(), "absolute_path": str(target)}


@router.put("/workspaces/{workspace}/file")
def write_workspace_file(workspace: str, payload: FileWriteRequest, user: User = Depends(get_current_user)):
    ws = _safe_ws_dir(user.id, workspace)
    target = _safe_file(ws, payload.path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(payload.content, encoding="utf-8")
    return {"ok": True, "path": target.relative_to(ws).as_posix()}


@router.post("/apply-files")
def batch_apply_files(payload: BatchApplyRequest, user: User = Depends(get_current_user)):
    p = _resolve_project_dir(user.id, workspace=payload.workspace, local_path=payload.local_path, create_if_missing=True)
    written: list[str] = []
    for item in payload.files:
        rel = (item.get("path") or "").strip()
        content = item.get("content", "")
        if not rel:
            continue
        dest = _safe_file(p, rel)
        if item.get("delete") == "true":
            if dest.exists() and dest.is_file():
                dest.unlink()
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(content, encoding="utf-8")
        written.append(dest.relative_to(p).as_posix())
    return {"ok": True, "written": written, "folder": str(p)}


@router.delete("/file")
def delete_project_file(
    path: str,
    workspace: str | None = None,
    local_path: str | None = None,
    user: User = Depends(get_current_user),
):
    p = _resolve_project_dir(user.id, workspace=workspace, local_path=local_path)
    target = _safe_file(p, path)
    if target.exists() and target.is_file():
        target.unlink()
    return {"ok": True}


@router.delete("/workspaces/{workspace}/file")
def delete_workspace_file(workspace: str, path: str, user: User = Depends(get_current_user)):
    ws = _safe_ws_dir(user.id, workspace)
    target = _safe_file(ws, path)
    if target.exists() and target.is_file():
        target.unlink()
    return {"ok": True}


@router.post("/run")
def run_workspace_file(payload: RunCodeRequest, user: User = Depends(get_current_user)):
    p = _resolve_project_dir(user.id, workspace=payload.workspace, local_path=payload.local_path)
    target = _safe_file(p, payload.file_path)
    if not target.exists():
        raise HTTPException(status_code=404, detail="File not found in project folder.")

    ext = target.suffix.lower()
    if ext == ".py":
        cmd = [sys.executable, str(target)]
    elif ext in {".js", ".mjs"}:
        node = shutil.which("node")
        if not node:
            raise HTTPException(status_code=503, detail="Node.js is not available on PATH.")
        cmd = [node, str(target)]
    else:
        raise HTTPException(
            status_code=400,
            detail="Direct Run supports .py and .js files. Use Live Preview for .html or Terminal for custom commands.",
        )

    try:
        proc = subprocess.run(
            cmd,
            cwd=str(p),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=25,
        )
        return {
            "exit_code": proc.returncode,
            "stdout": proc.stdout[:16000],
            "stderr": proc.stderr[:16000],
            "cwd": str(p),
        }
    except subprocess.TimeoutExpired:
        return {"exit_code": -1, "stdout": "", "stderr": "Execution timed out after 25 seconds.", "cwd": str(p)}


@router.post("/exec")
def execute_approved_command(payload: ExecCommandRequest, user: User = Depends(get_current_user)):
    p = _resolve_project_dir(user.id, workspace=payload.workspace, local_path=payload.local_path, create_if_missing=True)
    cmd_str = _normalize_win_command(payload.command.strip())
    _guard_command(cmd_str)
    try:
        if os.name == "nt":
            proc = subprocess.run(
                ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", cmd_str],
                cwd=str(p),
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=payload.timeout_sec,
            )
        else:
            proc = subprocess.run(
                ["/bin/sh", "-c", cmd_str],
                cwd=str(p),
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=payload.timeout_sec,
            )
        return {
            "command": payload.command,
            "cwd": str(p),
            "exit_code": proc.returncode,
            "stdout": proc.stdout[:24000],
            "stderr": proc.stderr[:24000],
        }
    except subprocess.TimeoutExpired:
        return {
            "command": payload.command,
            "cwd": str(p),
            "exit_code": -1,
            "stdout": "",
            "stderr": f"Command timed out after {payload.timeout_sec}s.",
        }


@router.post("/exec/stream")
async def stream_approved_command(payload: ExecCommandRequest, user: User = Depends(get_current_user)):
    """Real-time line-by-line SSE terminal execution on the user's PC with Stop/Kill support."""
    p = _resolve_project_dir(user.id, workspace=payload.workspace, local_path=payload.local_path, create_if_missing=True)
    cmd_str = _normalize_win_command(payload.command.strip())
    _guard_command(cmd_str)
    run_id = str(uuid.uuid4())

    args = (
        ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", cmd_str]
        if os.name == "nt"
        else ["/bin/sh", "-c", cmd_str]
    )

    async def event_stream():
        proc = subprocess.Popen(
            args,
            cwd=str(p),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )
        _ACTIVE_RUNS[run_id] = (user.id, proc)
        yield f"data: {json.dumps({'type': 'started', 'run_id': run_id, 'cwd': str(p), 'command': payload.command})}\n\n"

        def _read_next_line() -> str:
            if not proc.stdout:
                return ""
            return proc.stdout.readline()

        try:
            while True:
                line = await asyncio.to_thread(_read_next_line)
                if line:
                    yield f"data: {json.dumps({'type': 'output', 'line': line})}\n\n"
                elif proc.poll() is not None:
                    break
                else:
                    await asyncio.sleep(0.05)

            exit_code = proc.wait(timeout=5)
            yield f"data: {json.dumps({'type': 'done', 'run_id': run_id, 'exit_code': exit_code})}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'error': str(exc), 'exit_code': -1})}\n\n"
        finally:
            _ACTIVE_RUNS.pop(run_id, None)
            if proc.poll() is None:
                try:
                    proc.terminate()
                except Exception:
                    pass

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@router.post("/exec/kill/{run_id}")
def kill_running_command(run_id: str, user: User = Depends(get_current_user)):
    entry = _ACTIVE_RUNS.get(run_id)
    if not entry:
        return {"ok": True, "already_stopped": True}
    owner_id, proc = entry
    if owner_id != user.id:
        raise HTTPException(status_code=403, detail="Not authorized to stop this process.")
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            proc.terminate()
    except Exception:
        pass
    _ACTIVE_RUNS.pop(run_id, None)
    return {"ok": True}


@router.post("/agent/stream")
async def stream_coding_agent(
    payload: AgentCodeRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    project_dir = _resolve_project_dir(
        user.id, workspace=payload.workspace, local_path=payload.local_path, create_if_missing=True
    )

    runtime = await ollama_client.check_status()
    if not runtime["running"]:
        raise HTTPException(status_code=503, detail="Ollama local runtime is not running.")
    chat_models = await ollama_client.list_chat_model_names()
    if not chat_models:
        raise HTTPException(status_code=503, detail="No local coding model installed in Ollama.")

    pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
    coder_pick = next((m for m in chat_models if "coder" in m.lower() or "code" in m.lower()), None)
    model_name = payload.model or coder_pick or (pref.default_model if pref else "") or chat_models[0]
    if model_name not in chat_models:
        model_name = chat_models[0]

    file_list = _scan_files(project_dir, max_files=120)
    tree_summary = "\n".join(f"- {f['path']} ({f['size_bytes']} bytes)" for f in file_list[:60]) or "(empty folder)"

    context_blocks: list[str] = []
    budget = 24000
    sorted_files = sorted(file_list, key=lambda f: 0 if f["path"] == payload.active_file else 1)
    for finfo in sorted_files[:10]:
        fpath = _safe_file(project_dir, finfo["path"])
        try:
            txt = fpath.read_text(encoding="utf-8", errors="replace")[:4500]
        except Exception:
            continue
        if len(txt) > budget:
            break
        budget -= len(txt)
        context_blocks.append(f"--- FILE: {finfo['path']} ---\n{txt}")

    system_prompt = (
        "You are ZOONIE Agent inside ZOONIE Code Studio — a full-functional autonomous AI software engineer working directly on the user's PC project folder.\n"
        f"Active PC Folder: {project_dir}\n\n"
        "Use these exact structured tool blocks:\n"
        "1) Plan checklist steps:\n"
        "<<<STEP: Short clear step title>>>\n"
        "2) Create or edit files directly on the user's PC:\n"
        "<<<FILE: relative/path.ext>>>\n"
        "<complete updated file contents>\n"
        "<<<END_FILE>>>\n"
        "3) Propose terminal / install / run / test commands (paused with Ask-to-Continue approval):\n"
        "<<<CMD: exact command to run>>>\n\n"
        "Rules:\n"
        "- Always write complete, production-ready code with zero TODOs or placeholders.\n"
        "- If packages are needed (e.g. express, fastapi, flask, react), write package.json or requirements.txt AND propose the install command via <<<CMD: ...>>>.\n"
        "- Briefly explain your plan and changes clearly."
    )

    user_context = f"Project Folder: {project_dir}\nFile Tree:\n{tree_summary}\n"
    if context_blocks:
        user_context += "\nCurrent File Contents:\n" + "\n\n".join(context_blocks) + "\n"
    user_context += f"\nDeveloper Request:\n{payload.prompt.strip()}"

    messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
    for turn in payload.history[-8:]:
        if turn.role in ("user", "assistant") and turn.content.strip():
            messages.append({"role": turn.role, "content": turn.content[:4000]})
    messages.append({"role": "user", "content": user_context})

    async def event_stream():
        full_text = ""
        try:
            async for chunk in ollama_client.chat_stream(
                model_name,
                messages,
                options={"temperature": 0.2, "num_predict": 3072, "num_ctx": 4096},
                think=False if "qwen3" in model_name.lower() else None,
                keep_alive="30m",
            ):
                if chunk["delta"]:
                    full_text += chunk["delta"]
                    yield f"data: {json.dumps({'type': 'token', 'delta': chunk['delta'], 'model': model_name})}\n\n"
                if chunk["done"]:
                    parsed_steps = [m.group(1).strip() for m in STEP_BLOCK_RE.finditer(full_text)]
                    parsed_files: list[dict[str, Any]] = []
                    for match in FILE_BLOCK_RE.finditer(full_text):
                        rel = match.group(1).strip()
                        body = match.group(2).strip("\r\n") + "\n"
                        dest = _safe_file(project_dir, rel)
                        existed = dest.exists() and dest.is_file()
                        prev_content = dest.read_text(encoding="utf-8", errors="replace") if existed else ""
                        diff_str = _build_unified_diff(rel, prev_content, body)

                        if payload.auto_apply:
                            try:
                                dest.parent.mkdir(parents=True, exist_ok=True)
                                dest.write_text(body, encoding="utf-8")
                            except Exception:
                                pass

                        parsed_files.append(
                            {
                                "path": rel,
                                "content": body,
                                "is_new": not existed,
                                "previous_content": prev_content,
                                "diff": diff_str,
                            }
                        )

                    parsed_cmds = [m.group(1).strip() for m in CMD_BLOCK_RE.finditer(full_text)]
                    yield f"data: {json.dumps({'type': 'done', 'model': model_name, 'folder': str(project_dir), 'steps': parsed_steps, 'files': parsed_files, 'commands': parsed_cmds, 'auto_applied': payload.auto_apply, 'tokens_per_second': chunk.get('tokens_per_second')})}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'error': str(exc)})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")
