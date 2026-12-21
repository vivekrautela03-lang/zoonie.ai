# ZOONIE — Your Personal Offline AI Assistant

**ZOONIE** is a complete, offline-first personal AI assistant ecosystem inspired by ChatGPT's interaction design, powered locally by **Next.js**, **FastAPI**, **SQLite**, **ChromaDB**, **Argon2id**, **Ollama**, and **Electron**.

## Architecture Overview

```
USER
  │
ZOONIE FRONTEND (Next.js + React + TypeScript + Tailwind CSS / Electron)
  │  REST (127.0.0.1:8765) + WebSocket (/ws/chat)
LOCAL BACKEND (Python 3.12 + FastAPI)
  ├── Local Auth (Argon2id, HttpOnly Sessions, Offline Recovery Keys, Multi-User Isolation)
  ├── SQLite Database (SQLAlchemy + Versioned Migrations, 14 tables)
  ├── Chat & Streaming Engine (Ollama WebSocket token streaming, Stop/Regenerate/Continue)
  ├── Model Manager (Dynamic Ollama Discovery, Live Pull Progress, Parameters)
  ├── RAG & Document Library (PDF, DOCX, TXT, CSV, XLSX, MD, Images + ChromaDB)
  ├── Project Workspaces (Isolated Instructions, Files, Conversations & Project Memory)
  ├── Persistent Memory Centre (6 Categories, SQLite + ChromaDB Semantic Recall)
  ├── Offline Voice Engine (faster-whisper STT + Piper TTS)
  ├── AI Tools Centre (10 Functional Workflows + Safe AST Scientific Calculator)
  └── System Dashboard & Encrypted Backups (psutil CPU/RAM/Disk, GPU, Fernet .zbk Backups)
```

## Installation Instructions

### Prerequisites
- **Python 3.12+** (and `uv` or `pip`)
- **Node.js 20+**
- **Ollama** (https://ollama.com) for local LLM inference

### 1. Backend Setup
```powershell
cd d:\zoonie
uv venv backend\.venv --python 3.12
uv pip install --python backend\.venv\Scripts\python.exe -r backend\requirements.txt
```

### 2. Frontend Setup
```powershell
npm.cmd --prefix frontend install
npm.cmd --prefix frontend run build
```

### 3. Desktop Wrapper (Optional Electron)
```powershell
npm.cmd --prefix desktop install
npm.cmd --prefix desktop start
```

### 4. Launch Locally
```powershell
.\scripts\start-zoonie.ps1
```
Open `http://localhost:3000`.

## Model Installation Instructions

Pull one or more local models via the **Model Manager** screen inside ZOONIE or via CLI (requires internet once):

```powershell
# General Purpose
ollama pull llama3.2:3b
ollama pull qwen2.5:7b

# Coding
ollama pull qwen2.5-coder:7b

# Reasoning
ollama pull deepseek-r1:7b

# Local Embeddings for Document RAG & Memory
ollama pull nomic-embed-text
```

### Optional Offline Voice Setup
- **Speech-to-Text (`faster-whisper`)**:
  ```powershell
  uv pip install --python backend\.venv\Scripts\python.exe faster-whisper
  ```
- **Text-to-Speech (`Piper`)**:
  Place the `piper` executable on your system `PATH` and copy a `.onnx` + `.onnx.json` voice model into `d:\zoonie\storage\models\voice\`.

## Offline Operating Instructions

1. Ensure Ollama is running (`ollama serve` or the Ollama desktop daemon) with at least one downloaded model.
2. Disconnect Wi-Fi / Ethernet.
3. Run `.\scripts\start-zoonie.ps1` (or launch the Electron desktop app).
4. ZOONIE initializes SQLite, local Argon2id auth, ChromaDB, and Ollama on `127.0.0.1` with zero external calls.
5. Sign in with your local account (or Guest mode), open previous chats, query uploaded PDFs/DOCX/CSV files, save memories, and stream real AI answers offline.
6. Enable **Strict Offline Mode** in **Settings → Network & Offline** to block accidental model pull attempts while offline.

## Running Tests

```powershell
$env:PYTHONPATH = "d:\zoonie"
.\backend\.venv\Scripts\pytest.exe tests -v
```
