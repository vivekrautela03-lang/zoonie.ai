"""
ZOONIE Voice Agent — Local PC Task & Desktop Action Suite.
Adapted from Mark-LVIII / JARVIS local action modules for safe, offline-first
Windows/Desktop execution inside ZOONIE without Qt or cloud API dependencies.
"""
from __future__ import annotations

import ctypes
import difflib
import json
import os
import platform
import re
import shutil
import subprocess
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import quote_plus

import httpx
import psutil
from sqlalchemy.orm import Session

from backend.config import STORAGE_DIR
from backend.database.models import Memory
from backend.services.web_service import search_web_free

_OS = platform.system()
_NO_WINDOW = 0x08000000 if _OS == "Windows" else 0

SCREENSHOTS_DIR = STORAGE_DIR / "screenshots"
SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)

REMINDERS_FILE = STORAGE_DIR / "databases" / "voice_reminders.json"
REMINDERS_FILE.parent.mkdir(parents=True, exist_ok=True)

_REMINDER_LOCK = threading.Lock()
_ACTIVE_TIMERS: dict[str, threading.Timer] = {}

_START_APPS_LOCK = threading.Lock()
_START_APPS_CACHE: tuple[float, list[dict[str, str]]] = (0.0, [])


@dataclass
class ActionResult:
    tool: str
    status: str  # "done" | "needs_confirm" | "failed" | "info"
    summary: str
    data: dict[str, Any] = field(default_factory=dict)
    confirm_payload: dict[str, Any] | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "tool": self.tool,
            "status": self.status,
            "summary": self.summary,
            "data": self.data,
            "confirm_payload": self.confirm_payload,
        }


# ─────────────────────────────────────────────────────────────────────────────
# 1. Dynamic Windows Start Apps & App Launcher (adapted from Mark-LVIII)
# ─────────────────────────────────────────────────────────────────────────────
_APP_ALIASES: dict[str, list[str]] = {
    "notepad": ["notepad.exe"],
    "calculator": ["calc.exe", "calculator:"],
    "calc": ["calc.exe", "calculator:"],
    "paint": ["mspaint.exe"],
    "settings": ["ms-settings:"],
    "windows settings": ["ms-settings:"],
    "explorer": ["explorer.exe"],
    "file explorer": ["explorer.exe"],
    "files": ["explorer.exe"],
    "cmd": ["cmd.exe"],
    "command prompt": ["cmd.exe"],
    "powershell": ["powershell.exe"],
    "terminal": ["wt.exe", "powershell.exe"],
    "task manager": ["taskmgr.exe"],
    "control panel": ["control.exe"],
    "snipping tool": ["ms-screenclip:"],
    "clock": ["ms-clock:"],
    "calendar": ["outlookcal:"],
    "store": ["ms-windows-store:"],
    "microsoft store": ["ms-windows-store:"],
    "chrome": ["chrome.exe", "google chrome"],
    "google chrome": ["chrome.exe", "google chrome"],
    "edge": ["msedge.exe", "microsoft edge"],
    "microsoft edge": ["msedge.exe", "microsoft edge"],
    "firefox": ["firefox.exe"],
    "vscode": ["code.cmd", "code.exe", "visual studio code"],
    "vs code": ["code.cmd", "code.exe", "visual studio code"],
    "visual studio code": ["code.cmd", "code.exe", "visual studio code"],
    "spotify": ["spotify:", "spotify"],
    "discord": ["discord"],
    "whatsapp": ["whatsapp:", "whatsapp"],
    "word": ["winword.exe", "word"],
    "excel": ["excel.exe", "excel"],
    "powerpoint": ["powerpnt.exe", "powerpoint"],
    "vlc": ["vlc.exe", "vlc"],
    "steam": ["steam:", "steam"],
}


def _get_windows_start_apps() -> list[dict[str, str]]:
    global _START_APPS_CACHE
    now = time.monotonic()
    with _START_APPS_LOCK:
        ts, cached = _START_APPS_CACHE
        if cached and (now - ts) < 600:
            return cached

    rows: list[dict[str, str]] = []
    if _OS != "Windows":
        return rows
    try:
        proc = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "[Console]::OutputEncoding=[Text.Encoding]::UTF8; "
                "Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress",
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=12,
            creationflags=_NO_WINDOW,
        )
        raw = json.loads(proc.stdout.decode("utf-8", "replace") or "[]")
        if isinstance(raw, dict):
            raw = [raw]
        for r in raw:
            name = str(r.get("Name") or "").strip()
            appid = str(r.get("AppID") or "").strip()
            if name and appid and not re.match(r"^https?://", appid, re.I):
                rows.append({"name": name, "appid": appid})
    except Exception:
        rows = []

    with _START_APPS_LOCK:
        _START_APPS_CACHE = (now, rows)
    return rows


def _find_start_app(query: str) -> dict[str, str] | None:
    q = re.sub(r"[^a-z0-9]+", " ", query.lower()).strip()
    if not q:
        return None
    apps = _get_windows_start_apps()
    best: dict[str, str] | None = None
    best_score = 0.0
    for item in apps:
        name_norm = re.sub(r"[^a-z0-9]+", " ", item["name"].lower()).strip()
        appid_norm = re.sub(r"[^a-z0-9]+", " ", item["appid"].lower()).strip()
        if q == name_norm:
            return item
        if q in name_norm or q in appid_norm:
            score = 0.92 if name_norm.startswith(q) else 0.85
        else:
            score = difflib.SequenceMatcher(None, q, name_norm).ratio()
        if score > best_score:
            best_score = score
            best = item
    return best if best_score >= 0.70 else None


def open_app(app_name: str) -> ActionResult:
    cleaned = app_name.strip().strip("\"'.,!?")
    if not cleaned:
        return ActionResult("open_app", "failed", "Please tell me which application to open.")

    low = cleaned.lower()
    candidates = list(_APP_ALIASES.get(low, [])) + [cleaned]

    if _OS == "Windows":
        for cand in candidates:
            # 1. Executable on PATH (no shell)
            exe = shutil.which(cand)
            if exe:
                try:
                    subprocess.Popen([exe], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    return ActionResult("open_app", "done", f"Opened {cleaned}.", {"app": cleaned, "target": exe})
                except Exception:
                    pass
            # 2. URI scheme like ms-settings: or spotify:
            scheme, _, rest = cand.partition(":")
            if re.fullmatch(r"[A-Za-z][A-Za-z0-9+.\-]+", scheme or "") and (rest or cand.endswith(":")):
                try:
                    os.startfile(cand)  # type: ignore[attr-defined]
                    return ActionResult("open_app", "done", f"Opened {cleaned}.", {"app": cleaned, "target": cand})
                except Exception:
                    pass

        # 3. Dynamic Windows Start Apps catalog (Mark-LVIII installed_apps pattern)
        for cand in [cleaned, *candidates]:
            matched = _find_start_app(cand)
            if matched:
                try:
                    subprocess.Popen(
                        ["explorer.exe", f"shell:AppsFolder\\{matched['appid']}"],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                    return ActionResult(
                        "open_app",
                        "done",
                        f"Opened {matched['name']}.",
                        {"app": matched["name"], "appid": matched["appid"]},
                    )
                except Exception as exc:
                    return ActionResult("open_app", "failed", f"Found {matched['name']} but could not launch it: {exc}")

        return ActionResult("open_app", "failed", f"I could not find an installed application named '{cleaned}' on this PC.")

    # macOS / Linux fallback
    exe = shutil.which(cleaned)
    if exe:
        subprocess.Popen([exe], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return ActionResult("open_app", "done", f"Opened {cleaned}.", {"app": cleaned})
    return ActionResult("open_app", "failed", f"Could not find application '{cleaned}'.")


# ─────────────────────────────────────────────────────────────────────────────
# 2. Window Control (adapted from Mark-LVIII window_control.py)
# ─────────────────────────────────────────────────────────────────────────────
def _list_windows_win() -> list[dict[str, Any]]:
    if _OS != "Windows":
        return []
    user32 = ctypes.windll.user32
    results: list[dict[str, Any]] = []
    own_pid = os.getpid()

    @ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
    def _cb(hwnd, _lparam):
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value.strip()
        if not title or title in ("Program Manager", "Settings"):
            return True
        pid = ctypes.c_ulong()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value == own_pid:
            return True
        proc_name = ""
        try:
            proc_name = psutil.Process(pid.value).name()
        except Exception:
            pass
        results.append({"hwnd": int(hwnd), "pid": int(pid.value), "process": proc_name, "title": title})
        return True

    user32.EnumWindows(_cb, 0)
    return results


def window_control(action: str, app_name: str = "") -> ActionResult:
    act = (action or "list").strip().lower()
    if _OS != "Windows":
        return ActionResult("window_control", "failed", "Window management is currently supported on Windows.")

    windows = _list_windows_win()
    if act == "list":
        names = [f"{w['title']} ({w['process']})" for w in windows[:10]]
        return ActionResult(
            "window_control",
            "done",
            f"You have {len(windows)} open windows: " + (", ".join(w["title"] for w in windows[:5]) or "none"),
            {"count": len(windows), "windows": windows[:12], "summary_list": names},
        )

    want = app_name.strip().lower()
    if not want:
        return ActionResult("window_control", "failed", "Please specify which app or window to control.")

    matches = [
        w
        for w in windows
        if want in w["title"].lower() or want in w["process"].lower().replace(".exe", "")
    ]
    if not matches:
        return ActionResult("window_control", "failed", f"No open window matching '{app_name}' was found.")

    user32 = ctypes.windll.user32
    target = matches[0]
    hwnd = target["hwnd"]

    if act == "minimize":
        user32.ShowWindow(hwnd, 6)
        return ActionResult("window_control", "done", f"Minimized {target['title']}.", {"window": target})
    if act == "maximize":
        user32.ShowWindow(hwnd, 3)
        return ActionResult("window_control", "done", f"Maximized {target['title']}.", {"window": target})
    if act == "restore":
        user32.ShowWindow(hwnd, 9)
        return ActionResult("window_control", "done", f"Restored {target['title']}.", {"window": target})
    if act == "focus":
        user32.ShowWindow(hwnd, 9)
        user32.SetForegroundWindow(hwnd)
        return ActionResult("window_control", "done", f"Brought {target['title']} to the front.", {"window": target})
    if act == "close":
        # Protect ZOONIE / terminal / critical OS processes
        proc_low = target["process"].lower()
        if any(p in proc_low for p in ("python", "node", "uvicorn", "explorer", "svchost", "csrss")):
            return ActionResult("window_control", "failed", f"Protected system/runtime process ({target['process']}) was not closed.")
        WM_CLOSE = 0x0010
        user32.PostMessageW(hwnd, WM_CLOSE, 0, 0)
        return ActionResult("window_control", "done", f"Closed {target['title']}.", {"window": target})

    return ActionResult("window_control", "failed", f"Unsupported window action '{act}'.")


# ─────────────────────────────────────────────────────────────────────────────
# 3. System Control: Volume, Brightness, Media, Screenshot, Clipboard, Lock
# ─────────────────────────────────────────────────────────────────────────────
def _send_vk(vk_code: int, times: int = 1) -> None:
    if _OS != "Windows":
        return
    user32 = ctypes.windll.user32
    for _ in range(max(1, times)):
        user32.keybd_event(vk_code, 0, 0, 0)
        user32.keybd_event(vk_code, 0, 2, 0)
        time.sleep(0.03)


def system_control(action: str, value: Any = None, confirmed: bool = False) -> ActionResult:
    act = (action or "").strip().lower()

    if act == "volume_up":
        steps = max(1, min(25, int(value) // 2 if isinstance(value, (int, float)) else 5))
        _send_vk(0xAF, steps)  # VK_VOLUME_UP (each tap = 2%)
        return ActionResult("system_control", "done", f"Turned volume up by {steps * 2}%.", {"action": act})

    if act == "volume_down":
        steps = max(1, min(25, int(value) // 2 if isinstance(value, (int, float)) else 5))
        _send_vk(0xAE, steps)  # VK_VOLUME_DOWN
        return ActionResult("system_control", "done", f"Turned volume down by {steps * 2}%.", {"action": act})

    if act in ("volume_mute", "mute"):
        _send_vk(0xAD, 1)  # VK_VOLUME_MUTE
        return ActionResult("system_control", "done", "Toggled system mute.", {"action": act})

    if act in ("media_play_pause", "play_pause", "pause", "resume"):
        _send_vk(0xB3, 1)  # VK_MEDIA_PLAY_PAUSE
        return ActionResult("system_control", "done", "Toggled media play/pause.", {"action": act})

    if act in ("media_next", "next_track"):
        _send_vk(0xB0, 1)
        return ActionResult("system_control", "done", "Skipped to the next track.", {"action": act})

    if act in ("media_prev", "previous_track"):
        _send_vk(0xB1, 1)
        return ActionResult("system_control", "done", "Returned to the previous track.", {"action": act})

    if act in ("brightness_set", "brightness_up", "brightness_down"):
        if _OS != "Windows":
            return ActionResult("system_control", "failed", "Brightness control requires Windows WMI.")
        try:
            cur_proc = subprocess.run(
                [
                    "powershell",
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    "(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightness).CurrentBrightness",
                ],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=8,
                creationflags=_NO_WINDOW,
            )
            cur_str = cur_proc.stdout.decode("utf-8", "replace").strip()
            cur_val = int(re.search(r"\d+", cur_str).group(0)) if re.search(r"\d+", cur_str) else 50
            if act == "brightness_set" and value is not None:
                target = max(5, min(100, int(value)))
            elif act == "brightness_up":
                target = min(100, cur_val + (int(value) if value else 15))
            else:
                target = max(5, cur_val - (int(value) if value else 15))

            set_proc = subprocess.run(
                [
                    "powershell",
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    f"(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1,{target})",
                ],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=8,
                creationflags=_NO_WINDOW,
            )
            if set_proc.returncode != 0:
                return ActionResult("system_control", "failed", "This display does not expose WMI brightness control.")
            return ActionResult("system_control", "done", f"Set screen brightness to {target}%.", {"brightness": target})
        except Exception as exc:
            return ActionResult("system_control", "failed", f"Could not adjust brightness: {exc}")

    if act == "screenshot":
        try:
            from PIL import ImageGrab
            img = ImageGrab.grab()
            filename = f"zoonie_shot_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:6]}.png"
            out_path = SCREENSHOTS_DIR / filename
            img.save(out_path, format="PNG")
            return ActionResult(
                "system_control",
                "done",
                f"Captured your screen and saved it as {filename}.",
                {
                    "filename": filename,
                    "path": str(out_path),
                    "image_url": f"/api/voice/screenshots/{filename}",
                    "width": img.width,
                    "height": img.height,
                },
            )
        except Exception as exc:
            return ActionResult("system_control", "failed", f"Screenshot failed: {exc}")

    if act == "clipboard_read":
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", "Get-Clipboard"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=6,
            creationflags=_NO_WINDOW,
        )
        clip = proc.stdout.decode("utf-8", "replace").strip()
        if not clip:
            return ActionResult("system_control", "done", "Your clipboard is currently empty.", {"clipboard": ""})
        preview = clip[:240] + ("..." if len(clip) > 240 else "")
        return ActionResult("system_control", "done", f"Clipboard contains: {preview}", {"clipboard": clip[:2000]})

    if act == "clipboard_copy":
        text_val = str(value or "")
        subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", "Set-Clipboard -Value ([Console]::In.ReadToEnd())"],
            input=text_val.encode("utf-8"),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=6,
            creationflags=_NO_WINDOW,
        )
        return ActionResult("system_control", "done", "Copied text to your clipboard.", {"copied": text_val[:200]})

    if act == "lock_screen":
        if not confirmed:
            return ActionResult(
                "system_control",
                "needs_confirm",
                "Confirm to lock your Windows screen.",
                {"action": "lock_screen"},
                confirm_payload={"tool": "system_control", "args": {"action": "lock_screen"}},
            )
        if _OS == "Windows":
            ctypes.windll.user32.LockWorkStation()
            return ActionResult("system_control", "done", "Locked your PC.")
        return ActionResult("system_control", "failed", "Screen lock is only wired for Windows.")

    return ActionResult("system_control", "failed", f"Unknown system control action: {act}")


# ─────────────────────────────────────────────────────────────────────────────
# 4. System Status (adapted from Mark-LVIII system_monitor.py)
# ─────────────────────────────────────────────────────────────────────────────
def _nvml_gpu_percent() -> float | None:
    if _OS != "Windows":
        return None
    try:
        class _Util(ctypes.Structure):
            _fields_ = [("gpu", ctypes.c_uint), ("memory", ctypes.c_uint)]
        lib = ctypes.WinDLL(r"C:\Windows\System32\nvml.dll")
        lib.nvmlInit_v2()
        dev = ctypes.c_void_p()
        lib.nvmlDeviceGetHandleByIndex_v2(0, ctypes.byref(dev))
        u = _Util()
        lib.nvmlDeviceGetUtilizationRates(dev, ctypes.byref(u))
        return float(u.gpu)
    except Exception:
        return None


def system_status() -> ActionResult:
    cpu = round(psutil.cpu_percent(interval=0.25), 1)
    ram = psutil.virtual_memory()
    disk = psutil.disk_usage(str(Path.home().anchor or "/"))
    gpu = _nvml_gpu_percent()
    batt = psutil.sensors_battery() if hasattr(psutil, "sensors_battery") else None
    uptime_sec = time.time() - psutil.boot_time()
    uptime_str = f"{int(uptime_sec // 3600)}h {int((uptime_sec % 3600) // 60)}m"

    parts = [
        f"CPU is at {cpu}%",
        f"RAM is {round(ram.used / 1024**3, 1)} of {round(ram.total / 1024**3, 1)} GB ({ram.percent}%)",
        f"disk is {disk.percent}% used",
    ]
    if gpu is not None:
        parts.append(f"GPU is at {round(gpu, 1)}%")
    if batt is not None:
        parts.append(f"battery is {round(batt.percent)}% ({'charging' if batt.power_plugged else 'on battery'})")

    return ActionResult(
        "system_status",
        "done",
        ", ".join(parts) + f". Uptime is {uptime_str}.",
        {
            "cpu_percent": cpu,
            "ram_percent": round(ram.percent, 1),
            "ram_used_gb": round(ram.used / 1024**3, 1),
            "ram_total_gb": round(ram.total / 1024**3, 1),
            "disk_percent": round(disk.percent, 1),
            "gpu_percent": gpu,
            "battery_percent": round(batt.percent) if batt else None,
            "battery_plugged": batt.power_plugged if batt else None,
            "uptime": uptime_str,
        },
    )


# ─────────────────────────────────────────────────────────────────────────────
# 5. File Manager (Desktop / Downloads / Documents / Custom PC Folder)
# ─────────────────────────────────────────────────────────────────────────────
_BLOCKED_DIRS = {"c:\\windows", "c:\\program files", "c:\\program files (x86)", "c:\\programdata"}


def _resolve_user_dir(raw: str) -> Path:
    val = (raw or "").strip().strip("\"'")
    low = val.lower()
    if low in ("", "desktop", "my desktop"):
        return Path.home() / "Desktop"
    if low in ("downloads", "my downloads"):
        return Path.home() / "Downloads"
    if low in ("documents", "my documents"):
        return Path.home() / "Documents"
    if low in ("home", "user"):
        return Path.home()
    if low in ("zoonie", "workspace"):
        return STORAGE_DIR
    p = Path(val).expanduser().resolve()
    if str(p).lower().rstrip("\\/") in _BLOCKED_DIRS:
        raise ValueError("Protected Windows system directory cannot be modified.")
    return p


def file_manager(action: str, path: str = "", query: str = "", content: str = "") -> ActionResult:
    act = (action or "list").strip().lower()
    try:
        base = _resolve_user_dir(path)
    except ValueError as exc:
        return ActionResult("file_manager", "failed", str(exc))

    if act == "list":
        if not base.exists():
            return ActionResult("file_manager", "failed", f"Folder {base} does not exist.")
        items = sorted(base.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))[:20]
        listing = [{"name": p.name, "is_dir": p.is_dir()} for p in items]
        names = ", ".join(p["name"] for p in listing[:6]) or "empty"
        return ActionResult(
            "file_manager",
            "done",
            f"Found {len(listing)} items in {base.name}: {names}.",
            {"folder": str(base), "items": listing},
        )

    if act == "search":
        q = (query or "").strip().lower()
        if not q:
            return ActionResult("file_manager", "failed", "Tell me what file name to search for.")
        hits: list[str] = []
        for root_dir, _dirs, files in os.walk(base):
            if len(hits) >= 12:
                break
            for fn in files:
                if q in fn.lower():
                    hits.append(str(Path(root_dir) / fn))
                    if len(hits) >= 12:
                        break
        if not hits:
            return ActionResult("file_manager", "done", f"No files matching '{query}' were found in {base.name}.", {"hits": []})
        return ActionResult(
            "file_manager",
            "done",
            f"Found {len(hits)} matching file(s), including {Path(hits[0]).name}.",
            {"folder": str(base), "hits": hits},
        )

    if act == "create_folder":
        folder_name = re.sub(r'[<>:"/\\|?*]+', "_", (query or "New Folder").strip())
        target = base / folder_name
        target.mkdir(parents=True, exist_ok=True)
        return ActionResult("file_manager", "done", f"Created folder '{folder_name}' in {base.name}.", {"path": str(target)})

    if act == "create_file":
        raw_name = (query or f"zoonie_note_{datetime.now().strftime('%H%M%S')}.txt").strip()
        safe_name = re.sub(r'[<>:"/\\|?*]+', "_", raw_name)
        if "." not in safe_name:
            safe_name += ".txt"
        target = base / safe_name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content or "", encoding="utf-8")
        return ActionResult(
            "file_manager",
            "done",
            f"Created file '{safe_name}' in {base.name}.",
            {"path": str(target), "filename": safe_name},
        )

    if act == "open_folder":
        if not base.exists():
            return ActionResult("file_manager", "failed", f"Folder {base} does not exist.")
        if _OS == "Windows":
            os.startfile(str(base))  # type: ignore[attr-defined]
        return ActionResult("file_manager", "done", f"Opened {base} in File Explorer.", {"path": str(base)})

    return ActionResult("file_manager", "failed", f"Unsupported file action '{act}'.")


# ─────────────────────────────────────────────────────────────────────────────
# 6. Local Reminders & Countdown Timers (adapted from Mark-LVIII reminder.py)
# ─────────────────────────────────────────────────────────────────────────────
def _load_reminders() -> list[dict[str, Any]]:
    with _REMINDER_LOCK:
        if not REMINDERS_FILE.exists():
            return []
        try:
            return json.loads(REMINDERS_FILE.read_text(encoding="utf-8"))
        except Exception:
            return []


def _save_reminders(items: list[dict[str, Any]]) -> None:
    with _REMINDER_LOCK:
        REMINDERS_FILE.write_text(json.dumps(items, indent=2), encoding="utf-8")


def _fire_reminder(rem_id: str, message: str) -> None:
    items = _load_reminders()
    for item in items:
        if item["id"] == rem_id:
            item["status"] = "fired"
            item["fired_at"] = datetime.now().isoformat()
    _save_reminders(items)
    _ACTIVE_TIMERS.pop(rem_id, None)
    if _OS == "Windows":
        try:
            import winsound
            for freq in (880, 1100, 1320):
                winsound.Beep(freq, 140)
                time.sleep(0.05)
        except Exception:
            pass


def list_user_reminders(user_id: str) -> list[dict[str, Any]]:
    return [r for r in _load_reminders() if r.get("user_id") == user_id][-20:]


def dismiss_user_reminder(user_id: str, rem_id: str) -> bool:
    items = _load_reminders()
    new_items = [r for r in items if not (r.get("user_id") == user_id and r.get("id") == rem_id)]
    timer = _ACTIVE_TIMERS.pop(rem_id, None)
    if timer:
        timer.cancel()
    _save_reminders(new_items)
    return len(new_items) != len(items)


def reminder_timer(user_id: str, action: str = "set", message: str = "Timer complete", delay_seconds: int = 60) -> ActionResult:
    act = (action or "set").strip().lower()
    if act == "list":
        mine = [r for r in list_user_reminders(user_id) if r.get("status") == "scheduled"]
        if not mine:
            return ActionResult("reminder_timer", "done", "You have no active timers or reminders.", {"reminders": []})
        summary = ", ".join(f"{r['message']} at {r['due_label']}" for r in mine[:5])
        return ActionResult("reminder_timer", "done", f"Active reminders: {summary}.", {"reminders": mine})

    delay = max(5, min(86400, int(delay_seconds or 60)))
    due = datetime.now() + timedelta(seconds=delay)
    rem_id = uuid.uuid4().hex[:10]
    clean_msg = (message or "Reminder").strip()[:160]
    entry = {
        "id": rem_id,
        "user_id": user_id,
        "message": clean_msg,
        "due_at": due.isoformat(),
        "due_label": due.strftime("%I:%M %p"),
        "delay_seconds": delay,
        "status": "scheduled",
    }
    items = _load_reminders()
    items.append(entry)
    _save_reminders(items[-100:])

    timer = threading.Timer(delay, _fire_reminder, args=(rem_id, clean_msg))
    timer.daemon = True
    timer.start()
    _ACTIVE_TIMERS[rem_id] = timer

    if delay >= 3600:
        span = f"{delay // 3600} hour(s) and {(delay % 3600) // 60} minute(s)"
    elif delay >= 60:
        span = f"{delay // 60} minute(s)" + (f" and {delay % 60} seconds" if delay % 60 else "")
    else:
        span = f"{delay} seconds"

    return ActionResult(
        "reminder_timer",
        "done",
        f"Set a reminder for '{clean_msg}' in {span}, at {entry['due_label']}.",
        {"reminder": entry},
    )


# ─────────────────────────────────────────────────────────────────────────────
# 7. YouTube / Websites / Live Weather / Web Search / Time / Memory / Command
# ─────────────────────────────────────────────────────────────────────────────
_SITE_SHORTCUTS = {
    "youtube": "https://www.youtube.com",
    "google": "https://www.google.com",
    "github": "https://github.com",
    "gmail": "https://mail.google.com",
    "wikipedia": "https://www.wikipedia.org",
    "chatgpt": "https://chatgpt.com",
    "reddit": "https://www.reddit.com",
    "linkedin": "https://www.linkedin.com",
    "x": "https://x.com",
    "twitter": "https://x.com",
}


def open_website(url_or_name: str) -> ActionResult:
    raw = (url_or_name or "").strip().strip("\"'.,!?")
    if not raw:
        return ActionResult("open_website", "failed", "Tell me which website you want me to open.")
    low = raw.lower()
    if low in _SITE_SHORTCUTS:
        url = _SITE_SHORTCUTS[low]
    elif re.match(r"^https?://", low):
        url = raw
    elif "." in raw and " " not in raw:
        url = f"https://{raw}"
    else:
        url = f"https://www.google.com/search?q={quote_plus(raw)}"

    try:
        if _OS == "Windows":
            os.startfile(url)  # type: ignore[attr-defined]
        elif _OS == "Darwin":
            subprocess.Popen(["open", url])
        else:
            subprocess.Popen(["xdg-open", url])
        return ActionResult("open_website", "done", f"Opened {url} in your browser.", {"url": url})
    except Exception as exc:
        return ActionResult("open_website", "failed", f"Could not open browser: {exc}")


def youtube_play(query: str) -> ActionResult:
    q = (query or "").strip()
    if not q:
        return open_website("youtube")
    url = f"https://www.youtube.com/results?search_query={quote_plus(q)}"
    try:
        with httpx.Client(timeout=6.0, follow_redirects=True) as client:
            resp = client.get(
                url,
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"},
            )
            ids = re.findall(r'"videoId":"([A-Za-z0-9_-]{11})"', resp.text)
            for vid in ids:
                if f"/shorts/{vid}" not in resp.text:
                    url = f"https://www.youtube.com/watch?v={vid}"
                    break
    except Exception:
        pass
    res = open_website(url)
    return ActionResult(
        "youtube_play",
        res.status,
        f"Playing '{q}' on YouTube." if res.status == "done" else res.summary,
        {"query": q, "url": url},
    )


def weather_report(city: str) -> ActionResult:
    place = (city or "").strip()
    if not place:
        return ActionResult("weather_report", "failed", "Please tell me which city you want the weather for.")
    try:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            geo = client.get(
                "https://geocoding-api.open-meteo.com/v1/search",
                params={"name": place, "count": 1, "language": "en", "format": "json"},
            ).json()
            results = geo.get("results") or []
            if not results:
                return ActionResult("weather_report", "failed", f"Could not find weather coordinates for '{place}'.")
            loc = results[0]
            lat, lon = loc["latitude"], loc["longitude"]
            label = f"{loc.get('name', place)}, {loc.get('country', '')}".strip(", ")
            fc = client.get(
                "https://api.open-meteo.com/v1/forecast",
                params={
                    "latitude": lat,
                    "longitude": lon,
                    "current": "temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code",
                    "timezone": "auto",
                },
            ).json()
            cur = fc.get("current") or {}
            temp = cur.get("temperature_2m")
            feels = cur.get("apparent_temperature")
            hum = cur.get("relative_humidity_2m")
            wind = cur.get("wind_speed_10m")
            code = int(cur.get("weather_code", 0))
            cond_map = {
                0: "clear skies",
                1: "mainly clear",
                2: "partly cloudy",
                3: "overcast",
                45: "foggy",
                51: "light drizzle",
                61: "light rain",
                63: "moderate rain",
                65: "heavy rain",
                71: "snow",
                80: "rain showers",
                95: "thunderstorm",
            }
            cond = cond_map.get(code, "fair conditions")
            summary = (
                f"In {label}, it is currently {temp}°C (feels like {feels}°C) with {cond}, "
                f"{hum}% humidity, and wind at {wind} km/h."
            )
            return ActionResult(
                "weather_report",
                "done",
                summary,
                {"location": label, "temp_c": temp, "feels_c": feels, "humidity": hum, "wind_kmh": wind, "condition": cond},
            )
    except Exception:
        return ActionResult(
            "weather_report",
            "failed",
            f"I could not fetch live weather for {place} right now — you may be offline.",
        )


def voice_web_search(query: str) -> ActionResult:
    q = (query or "").strip()
    if not q:
        return ActionResult("web_search", "failed", "Tell me what you want me to search for.")
    try:
        import asyncio
        hits = asyncio.run(search_web_free(q, max_results=4))
        if not hits:
            return ActionResult("web_search", "failed", f"No web results were found for '{q}' (or you are offline).")
        top = hits[0]
        snippet = (top.get("snippet") or top.get("title") or "").strip()[:260]
        return ActionResult(
            "web_search",
            "done",
            f"Top result for {q}: {snippet}",
            {"query": q, "results": hits},
        )
    except Exception:
        return ActionResult("web_search", "failed", f"Web search for '{q}' failed — you may be offline.")


def time_date() -> ActionResult:
    now = datetime.now()
    spoken = now.strftime("It is %I:%M %p on %A, %B %d, %Y.")
    return ActionResult(
        "time_date",
        "done",
        spoken,
        {"time": now.strftime("%I:%M %p"), "date": now.strftime("%A, %B %d, %Y"), "iso": now.isoformat()},
    )


def save_memory(db: Session, user_id: str, title: str, content: str, category: str = "personal") -> ActionResult:
    clean_content = (content or "").strip()
    if not clean_content:
        return ActionResult("save_memory", "failed", "Tell me what you would like me to remember.")
    mem = Memory(
        user_id=user_id,
        category=category if category in ("preference", "personal", "summary", "project", "instruction", "knowledge") else "personal",
        title=(title or clean_content[:50]).strip()[:120],
        content=clean_content[:2000],
        is_enabled=True,
    )
    db.add(mem)
    db.commit()
    db.refresh(mem)
    return ActionResult(
        "save_memory",
        "done",
        f"Saved to your local ZOONIE memory: {mem.title}.",
        {"memory_id": mem.id, "title": mem.title},
    )


def run_shell_command(command: str, confirmed: bool = False) -> ActionResult:
    cmd = (command or "").strip()
    if not cmd:
        return ActionResult("run_shell_command", "failed", "No command provided.")
    low = cmd.lower()
    if any(bad in low for bad in ("format c:", "rm -rf /", "del /s /q c:\\", "rd /s /q c:\\", "shutdown /s", "stop-computer")):
        return ActionResult("run_shell_command", "failed", "Destructive system command was blocked for your safety.")

    if not confirmed:
        return ActionResult(
            "run_shell_command",
            "needs_confirm",
            f"Ask to continue before running on PC: {cmd}",
            {"command": cmd},
            confirm_payload={"tool": "run_shell_command", "args": {"command": cmd}},
        )

    proc = subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", cmd],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=45,
        creationflags=_NO_WINDOW,
    )
    out = (proc.stdout.decode("utf-8", "replace") + proc.stderr.decode("utf-8", "replace")).strip()
    snippet = out[:400] if out else f"Exited with code {proc.returncode}."
    return ActionResult(
        "run_shell_command",
        "done" if proc.returncode == 0 else "failed",
        snippet,
        {"command": cmd, "exit_code": proc.returncode, "output": out[:4000]},
    )


# ─────────────────────────────────────────────────────────────────────────────
# Unified Tool Dispatcher
# ─────────────────────────────────────────────────────────────────────────────
def execute_tool(
    tool: str,
    args: dict[str, Any],
    *,
    db: Session,
    user_id: str,
    confirmed: bool = False,
) -> ActionResult:
    t = (tool or "").strip().lower()
    args = args or {}

    if t == "open_app":
        return open_app(str(args.get("app_name") or args.get("app") or ""))
    if t == "window_control":
        return window_control(str(args.get("action") or "list"), str(args.get("app_name") or args.get("app") or ""))
    if t == "system_control":
        return system_control(str(args.get("action") or ""), args.get("value"), confirmed=confirmed)
    if t == "system_status":
        return system_status()
    if t == "file_manager":
        return file_manager(
            str(args.get("action") or "list"),
            str(args.get("path") or ""),
            str(args.get("query") or args.get("name") or ""),
            str(args.get("content") or ""),
        )
    if t == "reminder_timer":
        return reminder_timer(
            user_id=user_id,
            action=str(args.get("action") or "set"),
            message=str(args.get("message") or "Reminder"),
            delay_seconds=int(args.get("delay_seconds") or 60),
        )
    if t == "open_website":
        return open_website(str(args.get("url") or args.get("site") or ""))
    if t == "youtube_play":
        return youtube_play(str(args.get("query") or ""))
    if t == "weather_report":
        return weather_report(str(args.get("city") or ""))
    if t == "web_search":
        return voice_web_search(str(args.get("query") or ""))
    if t == "time_date":
        return time_date()
    if t == "save_memory":
        return save_memory(
            db,
            user_id,
            str(args.get("title") or ""),
            str(args.get("content") or ""),
            str(args.get("category") or "personal"),
        )
    if t == "run_shell_command":
        return run_shell_command(str(args.get("command") or ""), confirmed=confirmed)

    return ActionResult(t or "unknown", "failed", f"Unknown voice action '{t}'.")
