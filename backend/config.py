from pathlib import Path
import os

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
STORAGE_DIR = Path(os.environ.get("ZOONIE_STORAGE_DIR", str(ROOT_DIR / "storage"))).resolve()
DATABASES_DIR = STORAGE_DIR / "databases"
DOCUMENTS_DIR = STORAGE_DIR / "documents"
BACKUPS_DIR = STORAGE_DIR / "backups"
MODELS_STORAGE_DIR = STORAGE_DIR / "models"
WORKSPACES_DIR = STORAGE_DIR / "workspaces"
MEDIA_DIR = STORAGE_DIR / "media"
CHROMA_DIR = DATABASES_DIR / "chroma"
SQLITE_DB_PATH = DATABASES_DIR / "zoonie.db"

for _d in (
    STORAGE_DIR,
    DATABASES_DIR,
    DOCUMENTS_DIR,
    BACKUPS_DIR,
    MODELS_STORAGE_DIR,
    WORKSPACES_DIR,
    MEDIA_DIR,
    CHROMA_DIR,
):
    _d.mkdir(parents=True, exist_ok=True)

# Security & network defaults: localhost-only binding
HOST = os.environ.get("ZOONIE_HOST", "127.0.0.1")
PORT = int(os.environ.get("ZOONIE_PORT", "8765"))
OLLAMA_BASE_URL = os.environ.get("ZOONIE_OLLAMA_URL", "http://127.0.0.1:11434")

# File upload security limits
MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB
ALLOWED_EXTENSIONS = {
    ".pdf", ".docx", ".txt", ".csv", ".xlsx", ".md", ".markdown",
    ".png", ".jpg", ".jpeg", ".webp", ".gif", ".json", ".py", ".ts", ".js",
}

# Session policy
DEFAULT_SESSION_HOURS = 24
REMEMBER_SESSION_DAYS = 30
GUEST_SESSION_HOURS = 12
