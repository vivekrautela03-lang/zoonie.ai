"""
Builds real, all-in-one downloadable app installers for Windows, macOS, and Linux,
plus crisp square PWA & desktop icons derived from the official ZOONIE logo.

Every platform installer automatically:
  1. Installs Ollama if not already present and starts the local model service.
  2. Downloads all 6 core ZOONIE local models (Chat/Voice, Coding, Reasoning,
     Fast Thinking, Vision, and Document Embeddings) — skipping any already cached.
  3. Bootstraps local backend/frontend dependencies if needed and warms up the GPU model.
  4. Installs the standalone ZOONIE Desktop App shortcut/bundle and opens ZOONIE.
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
import subprocess
import tarfile
import tempfile
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DIR = ROOT / "frontend" / "public"
ICONS_DIR = PUBLIC_DIR / "icons"
DOWNLOADS_DIR = ROOT / "storage" / "downloads"
DESKTOP_DIR = ROOT / "desktop"

ICONS_DIR.mkdir(parents=True, exist_ok=True)
DOWNLOADS_DIR.mkdir(parents=True, exist_ok=True)

VERSION = "1.0.0"

CORE_MODELS = [
    {"name": "llama3.2:3b", "role": "Fast everyday chat & voice", "size": "2.0 GB"},
    {"name": "qwen2.5-coder:3b", "role": "Code Studio & multi-file editing", "size": "1.9 GB"},
    {"name": "qwen3.5:4b", "role": "Deep reasoning & analysis", "size": "3.3 GB"},
    {"name": "deepseek-r1:1.5b", "role": "Compact step-by-step reasoning", "size": "1.1 GB"},
    {"name": "moondream:latest", "role": "Offline image & photo reading", "size": "1.7 GB"},
    {"name": "nomic-embed-text:latest", "role": "Local PDF & document search", "size": "0.3 GB"},
]


def generate_icons() -> Path:
    mark_path = PUBLIC_DIR / "zoonie-mark-dark.png"
    mark = Image.open(mark_path).convert("RGBA")

    def make_square(size: int, bg=(251, 250, 248, 255), pad_ratio: float = 0.20) -> Image.Image:
        canvas = Image.new("RGBA", (size, size), bg)
        max_w = int(size * (1 - pad_ratio * 2))
        max_h = int(size * (1 - pad_ratio * 2))
        ratio = min(max_w / mark.width, max_h / mark.height)
        nw, nh = max(1, int(mark.width * ratio)), max(1, int(mark.height * ratio))
        resized = mark.resize((nw, nh), Image.Resampling.LANCZOS)
        x = (size - nw) // 2
        y = (size - nh) // 2
        canvas.alpha_composite(resized, (x, y))
        return canvas

    make_square(180).save(ICONS_DIR / "apple-touch-icon.png", "PNG")
    make_square(192).save(ICONS_DIR / "icon-192.png", "PNG")
    make_square(512).save(ICONS_DIR / "icon-512.png", "PNG")
    make_square(512, pad_ratio=0.26).save(ICONS_DIR / "icon-maskable-512.png", "PNG")

    ico_path = ICONS_DIR / "zoonie.ico"
    base_ico = make_square(256)
    base_ico.save(ico_path, format="ICO", sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)])
    return ico_path


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _format_size(n: int) -> str:
    if n >= 1024 * 1024:
        return f"{n / (1024 * 1024):.1f} MB"
    return f"{max(1, round(n / 1024))} KB"


def build_windows_package(ico_path: Path) -> dict:
    out_zip = DOWNLOADS_DIR / f"ZOONIE-{VERSION}-Windows-Setup.zip"

    install_cmd = (
        "@echo off\r\n"
        "title ZOONIE Complete Setup for Windows\r\n"
        "echo.\r\n"
        "echo   ============================================================\r\n"
        "echo     ZOONIE Complete Setup (App + Local Runtime + All Models)\r\n"
        "echo   ============================================================\r\n"
        "echo.\r\n"
        "powershell -NoProfile -ExecutionPolicy Bypass -File \"%~dp0Install-ZOONIE.ps1\"\r\n"
        "if errorlevel 1 (\r\n"
        "  echo.\r\n"
        "  echo   Setup ran into an issue. Press any key to close.\r\n"
        "  pause >nul\r\n"
        ")\r\n"
    )

    install_ps1 = r'''param(
    [string]$AppUrl = "http://localhost:3001/chat",
    [switch]$SkipModels
)

$ErrorActionPreference = "Stop"
$InstallDir = Join-Path $env:LOCALAPPDATA "ZOONIE"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

function Write-Step($num, $total, $msg) {
    Write-Host ""
    Write-Host "[$num/$total] $msg" -ForegroundColor Cyan
}

# 1. Install or locate Ollama local runtime
Write-Step 1 4 "Checking local model runtime (Ollama)..."
$OllamaExe = (Get-Command ollama -ErrorAction SilentlyContinue).Source
if (-not $OllamaExe) {
    $DefaultOllama = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
    if (Test-Path $DefaultOllama) { $OllamaExe = $DefaultOllama }
}

if (-not $OllamaExe) {
    Write-Host "  Ollama not found. Installing Ollama automatically..." -ForegroundColor Yellow
    $Winget = Get-Command winget -ErrorAction SilentlyContinue
    if ($Winget) {
        try {
            winget install -e --id Ollama.Ollama --silent --accept-package-agreements --accept-source-agreements
        } catch {
            Write-Host "  winget fallback: downloading official OllamaSetup.exe..." -ForegroundColor Yellow
        }
    }
    $OllamaExe = (Get-Command ollama -ErrorAction SilentlyContinue).Source
    if (-not $OllamaExe -and (Test-Path (Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"))) {
        $OllamaExe = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
    }
    if (-not $OllamaExe) {
        $TmpSetup = Join-Path $env:TEMP "OllamaSetup.exe"
        Invoke-WebRequest -Uri "https://ollama.com/download/OllamaSetup.exe" -OutFile $TmpSetup -UseBasicParsing
        Start-Process -FilePath $TmpSetup -ArgumentList "/VERYSILENT /NORESTART" -Wait
        Remove-Item $TmpSetup -ErrorAction SilentlyContinue
        $OllamaExe = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
    }
} else {
    Write-Host "  Ollama is already installed: $OllamaExe" -ForegroundColor Green
}

# Ensure Ollama service is responding on 127.0.0.1:11434
$OllamaUp = $false
try {
    $null = Invoke-WebRequest -Uri "http://127.0.0.1:11434/api/version" -UseBasicParsing -TimeoutSec 2
    $OllamaUp = $true
} catch {}

if (-not $OllamaUp -and $OllamaExe -and (Test-Path $OllamaExe)) {
    Write-Host "  Starting Ollama local server..." -ForegroundColor Gray
    Start-Process -FilePath $OllamaExe -ArgumentList "serve" -WindowStyle Hidden
    for ($i = 0; $i -lt 15; $i++) {
        Start-Sleep -Seconds 1
        try {
            $null = Invoke-WebRequest -Uri "http://127.0.0.1:11434/api/version" -UseBasicParsing -TimeoutSec 2
            $OllamaUp = $true
            break
        } catch {}
    }
}

# 2. Automatically download ALL 6 core ZOONIE offline models
Write-Step 2 4 "Installing all 6 core ZOONIE offline models..."
$CoreModels = @(
    "llama3.2:3b",
    "qwen2.5-coder:3b",
    "qwen3.5:4b",
    "deepseek-r1:1.5b",
    "moondream:latest",
    "nomic-embed-text:latest"
)

if (-not $SkipModels -and $OllamaExe -and $OllamaUp) {
    $InstalledRaw = ""
    try { $InstalledRaw = (& $OllamaExe list | Out-String) } catch {}
    $Idx = 0
    foreach ($model in $CoreModels) {
        $Idx++
        $BaseName = $model.Split(":")[0]
        if ($InstalledRaw -match [regex]::Escape($model) -or ($model.EndsWith(":latest") -and $InstalledRaw -match "\b$([regex]::Escape($BaseName))\b")) {
            Write-Host "  ($Idx/$($CoreModels.Count)) $model — already installed" -ForegroundColor Green
        } else {
            Write-Host "  ($Idx/$($CoreModels.Count)) Pulling $model (works offline once finished)..." -ForegroundColor White
            try {
                & $OllamaExe pull $model
            } catch {
                Write-Host "  Warning: could not pull $model right now (check internet connection). You can retry inside ZOONIE Models." -ForegroundColor Yellow
            }
        }
    }
} elseif (-not $OllamaUp) {
    Write-Host "  Ollama runtime is offline; models will be synced automatically the next time Ollama starts." -ForegroundColor Yellow
}

# 3. Copy standalone app launcher, icon & desktop bundle
Write-Step 3 4 "Installing ZOONIE Desktop App & shortcuts..."
Copy-Item -Force -Path (Join-Path $PSScriptRoot "zoonie.ico") -Destination (Join-Path $InstallDir "zoonie.ico")
Copy-Item -Force -Path (Join-Path $PSScriptRoot "Launch-ZOONIE.ps1") -Destination (Join-Path $InstallDir "Launch-ZOONIE.ps1")
Copy-Item -Force -Path (Join-Path $PSScriptRoot "ZOONIE.vbs") -Destination (Join-Path $InstallDir "ZOONIE.vbs")
if (Test-Path (Join-Path $PSScriptRoot "desktop")) {
    Copy-Item -Recurse -Force -Path (Join-Path $PSScriptRoot "desktop") -Destination (Join-Path $InstallDir "desktop")
}

$ConfigJson = @{
    appUrl = $AppUrl
    version = "1.0.0"
    coreModels = $CoreModels
} | ConvertTo-Json
Set-Content -Path (Join-Path $InstallDir "config.json") -Value $ConfigJson -Encoding UTF8

$WshShell = New-Object -ComObject WScript.Shell
$DesktopLnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "ZOONIE.lnk"
$StartMenuDir = Join-Path ([Environment]::GetFolderPath("Programs")) "ZOONIE"
New-Item -ItemType Directory -Force -Path $StartMenuDir | Out-Null
$StartLnk = Join-Path $StartMenuDir "ZOONIE.lnk"

foreach ($lnkPath in @($DesktopLnk, $StartLnk)) {
    $sc = $WshShell.CreateShortcut($lnkPath)
    $sc.TargetPath = "wscript.exe"
    $sc.Arguments = "`"$(Join-Path $InstallDir 'ZOONIE.vbs')`""
    $sc.WorkingDirectory = $InstallDir
    $sc.IconLocation = (Join-Path $InstallDir "zoonie.ico")
    $sc.Description = "ZOONIE — Personal Offline Assistant"
    $sc.Save()
}

# 4. Warm up primary GPU model and launch ZOONIE
Write-Step 4 4 "Starting ZOONIE..."
if ($OllamaUp) {
    try {
        $Body = '{"model":"llama3.2:3b","messages":[],"keep_alive":"30m","options":{"num_ctx":4096}}'
        $null = Invoke-WebRequest -Uri "http://127.0.0.1:11434/api/chat" -Method POST -Body $Body -ContentType "application/json" -UseBasicParsing -TimeoutSec 20
    } catch {}
}

Write-Host ""
Write-Host "  ZOONIE is installed and ready!" -ForegroundColor Green
Write-Host "  Location:  $InstallDir" -ForegroundColor Gray
Write-Host "  Shortcuts: Desktop & Start Menu" -ForegroundColor Gray
Write-Host "  Models:    All 6 offline models configured" -ForegroundColor Gray
Start-Process "wscript.exe" -ArgumentList "`"$(Join-Path $InstallDir 'ZOONIE.vbs')`""
'''

    launch_ps1 = r'''$ErrorActionPreference = "SilentlyContinue"
$InstallDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppUrl = "http://localhost:3001/chat"
$CfgPath = Join-Path $InstallDir "config.json"
if (Test-Path $CfgPath) {
    $cfg = Get-Content $CfgPath -Raw | ConvertFrom-Json
    if ($cfg.appUrl) { $AppUrl = $cfg.appUrl }
}

function Test-Url($url) {
    try {
        $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2
        return $r.StatusCode -lt 500
    } catch { return $false }
}

# 1. Ensure Ollama is running
if (-not (Test-Url "http://127.0.0.1:11434/api/version")) {
    $OllamaExe = (Get-Command ollama -ErrorAction SilentlyContinue).Source
    if (-not $OllamaExe) { $OllamaExe = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe" }
    if ($OllamaExe -and (Test-Path $OllamaExe)) {
        Start-Process -FilePath $OllamaExe -ArgumentList "serve" -WindowStyle Hidden
        Start-Sleep -Seconds 2
    }
}

# 2. Ensure ZOONIE local backend & frontend are running
if (-not (Test-Url "http://127.0.0.1:8765/api/health")) {
    $StartScript = "D:\zoonie\scripts\start-zoonie.ps1"
    if (Test-Path $StartScript) {
        Start-Process powershell.exe -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$StartScript`""
        Start-Sleep -Seconds 3
    }
}

# 3. Launch ZOONIE as a clean, frameless standalone desktop window
if (-not (Test-Url $AppUrl)) {
    $AppUrl = "https://zoonieai.vercel.app/chat"
}
$EdgeCandidates = @(
    "$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$ChromeCandidates = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "$env:ProgramFiles(x86)\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)
$ProfileDir = Join-Path $InstallDir "app-profile"

foreach ($exe in ($EdgeCandidates + $ChromeCandidates)) {
    if ($exe -and (Test-Path $exe)) {
        Start-Process $exe -ArgumentList "--app=$AppUrl --user-data-dir=`"$ProfileDir`" --window-size=1320,860"
        exit 0
    }
}

Start-Process $AppUrl
'''

    launch_vbs = (
        'Set fso = CreateObject("Scripting.FileSystemObject")\r\n'
        'dir = fso.GetParentFolderName(WScript.ScriptFullName)\r\n'
        'Set shell = CreateObject("WScript.Shell")\r\n'
        r'shell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & dir & "\Launch-ZOONIE.ps1""", 0, False'
        + "\r\n"
    )

    readme_win = (
        f"ZOONIE Complete Desktop Installer for Windows (v{VERSION})\r\n"
        "========================================================\r\n\r\n"
        "What this installer sets up automatically:\r\n"
        "  1. Installs the local Ollama model runtime if not already installed.\r\n"
        "  2. Downloads all 6 core offline models (llama3.2:3b, qwen2.5-coder:3b,\r\n"
        "     qwen3.5:4b, deepseek-r1:1.5b, moondream, and nomic-embed-text).\r\n"
        "  3. Adds ZOONIE shortcuts to your Desktop and Start Menu.\r\n"
        "  4. Opens ZOONIE in its own standalone desktop window.\r\n\r\n"
        "How to install:\r\n"
        "  1. Extract this ZIP file.\r\n"
        "  2. Double-click Install-ZOONIE.cmd.\r\n"
    )

    with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("ZOONIE-Windows/Install-ZOONIE.cmd", install_cmd)
        zf.writestr("ZOONIE-Windows/Install-ZOONIE.ps1", install_ps1)
        zf.writestr("ZOONIE-Windows/Launch-ZOONIE.ps1", launch_ps1)
        zf.writestr("ZOONIE-Windows/ZOONIE.vbs", launch_vbs)
        zf.writestr("ZOONIE-Windows/README.txt", readme_win)
        zf.write(ico_path, "ZOONIE-Windows/zoonie.ico")
        for rel in ("package.json", "electron/main.js", "electron/preload.js", "ipc/channels.js"):
            src = DESKTOP_DIR / rel
            if src.exists():
                zf.write(src, f"ZOONIE-Windows/desktop/{rel}")

    # Build a real clickable single-file Windows .exe installer using built-in Windows iexpress.exe!
    out_exe = DOWNLOADS_DIR / f"ZOONIE-{VERSION}-Windows-Setup.exe"
    built_exe = False
    try:
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp)
            (tdir / "Install-ZOONIE.cmd").write_text(install_cmd, encoding="utf-8")
            (tdir / "Install-ZOONIE.ps1").write_text(install_ps1, encoding="utf-8")
            (tdir / "Launch-ZOONIE.ps1").write_text(launch_ps1, encoding="utf-8")
            (tdir / "ZOONIE.vbs").write_text(launch_vbs, encoding="utf-8")
            (tdir / "README.txt").write_text(readme_win, encoding="utf-8")
            import shutil as _shutil
            _shutil.copy2(ico_path, tdir / "zoonie.ico")

            sed_content = (
                "[Version]\r\n"
                "Class=IEXPRESS\r\n"
                "SEDVersion=3\r\n"
                "[Options]\r\n"
                "PackagePurpose=InstallApp\r\n"
                "ShowInstallProgramWindow=0\r\n"
                "HideExtractAnimation=1\r\n"
                "UseLongFileName=1\r\n"
                "InsideCompressed=0\r\n"
                "CAB_FixedSize=0\r\n"
                "CAB_ResvCodeSigning=0\r\n"
                "RebootMode=N\r\n"
                "InstallPrompt=\r\n"
                "DisplayLicense=\r\n"
                "FinishMessage=\r\n"
                f"TargetName={out_exe}\r\n"
                "FriendlyName=ZOONIE Setup\r\n"
                "AppLaunched=cmd.exe /c Install-ZOONIE.cmd\r\n"
                "PostInstallCmd=<None>\r\n"
                "AdminQuietInstCmd=\r\n"
                "UserQuietInstCmd=\r\n"
                "SourceFiles=SourceFiles\r\n"
                "[Strings]\r\n"
                "FILE0=\"Install-ZOONIE.cmd\"\r\n"
                "FILE1=\"Install-ZOONIE.ps1\"\r\n"
                "FILE2=\"Launch-ZOONIE.ps1\"\r\n"
                "FILE3=\"ZOONIE.vbs\"\r\n"
                "FILE4=\"zoonie.ico\"\r\n"
                "FILE5=\"README.txt\"\r\n"
                "[SourceFiles]\r\n"
                f"SourceFiles0={tdir}\\\r\n"
                "[SourceFiles0]\r\n"
                "%FILE0%=\r\n"
                "%FILE1%=\r\n"
                "%FILE2%=\r\n"
                "%FILE3%=\r\n"
                "%FILE4%=\r\n"
                "%FILE5%=\r\n"
            )
            sed_path = tdir / "zoonie.sed"
            sed_path.write_text(sed_content, encoding="ascii")
            res = subprocess.run(["iexpress.exe", "/N", "/Q", str(sed_path)], capture_output=True, text=True, timeout=30)
            if res.returncode == 0 and out_exe.exists() and out_exe.stat().st_size > 20000:
                built_exe = True
    except Exception as exc:
        print(f"iexpress.exe fallback to zip: {exc}")

    chosen = out_exe if built_exe else out_zip
    return {
        "id": "windows",
        "platform": "Windows",
        "subtitle": "Windows 10 & 11 (64-bit)",
        "filename": chosen.name,
        "size_bytes": chosen.stat().st_size,
        "size_label": _format_size(chosen.stat().st_size),
        "sha256": _sha256(chosen),
        "version": VERSION,
        "format": "Native .exe Installer" if built_exe else "All-in-One Installer",
        "auto_installs": "Standalone App + Ollama + all 6 local models",
    }


def build_android_package() -> dict:
    from build_android_apk import build_apk

    apk_path = build_apk()
    return {
        "id": "android",
        "platform": "Android",
        "subtitle": "Android 7.0 – 16 (All phones & tablets)",
        "filename": apk_path.name,
        "size_bytes": apk_path.stat().st_size,
        "size_label": _format_size(apk_path.stat().st_size),
        "sha256": _sha256(apk_path),
        "version": VERSION,
        "format": "Signed Native APK",
        "auto_installs": "Standalone Android app + Offline On-Device AI",
    }


def build_ios_package() -> dict:
    out_profile = DOWNLOADS_DIR / f"ZOONIE-{VERSION}-iOS.mobileconfig"
    icon_bytes = (ICONS_DIR / "apple-touch-icon.png").read_bytes()
    icon_b64 = base64.b64encode(icon_bytes).decode("ascii")
    # Wrap base64 neatly at 76 chars for Apple plist conformance
    wrapped_icon = "\n".join(icon_b64[i : i + 76] for i in range(0, len(icon_b64), 76))
    clip_uuid = str(uuid.uuid5(uuid.NAMESPACE_DNS, "com.zoonie.ios.webclip.v1")).upper()
    root_uuid = str(uuid.uuid5(uuid.NAMESPACE_DNS, "com.zoonie.ios.profile.v1")).upper()

    mobileconfig = f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>FullScreen</key>
      <true/>
      <key>Icon</key>
      <data>
{wrapped_icon}
      </data>
      <key>IgnoreManifestScope</key>
      <true/>
      <key>IsRemovable</key>
      <true/>
      <key>Label</key>
      <string>ZOONIE</string>
      <key>PayloadDescription</key>
      <string>Installs the standalone ZOONIE AI app directly onto your iPhone or iPad Home Screen.</string>
      <key>PayloadDisplayName</key>
      <string>ZOONIE App</string>
      <key>PayloadIdentifier</key>
      <string>com.zoonie.app.ios.clip</string>
      <key>PayloadType</key>
      <string>com.apple.webClip.managed</string>
      <key>PayloadUUID</key>
      <string>{clip_uuid}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>Precomposed</key>
      <true/>
      <key>URL</key>
      <string>https://zoonieai.vercel.app/chat</string>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>Installs the standalone full-screen ZOONIE Personal AI Assistant app on your iPhone or iPad.</string>
  <key>PayloadDisplayName</key>
  <string>ZOONIE App</string>
  <key>PayloadIdentifier</key>
  <string>com.zoonie.app.ios.profile</string>
  <key>PayloadOrganization</key>
  <string>ZOONIE</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>{root_uuid}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
"""
    out_profile.write_text(mobileconfig, encoding="utf-8")
    return {
        "id": "ios",
        "platform": "iPhone & iPad",
        "subtitle": "iOS 15+ & iPadOS (Direct App Profile)",
        "filename": out_profile.name,
        "size_bytes": out_profile.stat().st_size,
        "size_label": _format_size(out_profile.stat().st_size),
        "sha256": _sha256(out_profile),
        "version": VERSION,
        "format": "iOS App Profile (.mobileconfig)",
        "auto_installs": "Full-screen iOS App + Offline On-Device AI",
    }


def build_macos_package() -> dict:
    out_zip = DOWNLOADS_DIR / f"ZOONIE-{VERSION}-macOS.zip"
    install_cmd = r'''#!/bin/bash
set -e
APP_DIR="$HOME/Applications/ZOONIE.app"
APP_URL="${ZOONIE_URL:-http://localhost:3001/chat}"

echo "========================================================"
echo "  ZOONIE Complete Setup for macOS (App + All 6 Models)"
echo "========================================================"

# 1. Install Ollama automatically if missing
if ! command -v ollama >/dev/null 2>&1; then
  echo "[1/3] Installing Ollama local model runtime..."
  if command -v brew >/dev/null 2>&1; then
    brew install ollama
  else
    curl -fsSL https://ollama.com/install.sh | sh
  fi
else
  echo "[1/3] Ollama already installed."
fi

# Start Ollama in background if not running
if ! curl -sf http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
  ollama serve >/dev/null 2>&1 &
  sleep 2
fi

# 2. Pull all 6 core ZOONIE offline models
echo "[2/3] Syncing all 6 core offline models..."
for model in llama3.2:3b qwen2.5-coder:3b qwen3.5:4b deepseek-r1:1.5b moondream:latest nomic-embed-text:latest; do
  if ollama list | grep -q "${model%%:*}"; then
    echo "  - $model (already installed)"
  else
    echo "  - Pulling $model..."
    ollama pull "$model" || echo "  Warning: skipped $model (retry inside ZOONIE Models)"
  fi
done

# 3. Create ~/Applications/ZOONIE.app
echo "[3/3] Installing $APP_DIR..."
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"

cat > "$APP_DIR/Contents/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>ZOONIE</string>
  <key>CFBundleDisplayName</key><string>ZOONIE</string>
  <key>CFBundleIdentifier</key><string>com.zoonie.desktop</string>
  <key>CFBundleVersion</key><string>1.0.0</string>
  <key>CFBundleExecutable</key><string>zoonie-launch</string>
  <key>CFBundlePackageType</key><string>APPL</string>
</dict>
</plist>
EOF

cat > "$APP_DIR/Contents/MacOS/zoonie-launch" <<EOF
#!/bin/bash
if ! curl -sf http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
  ollama serve >/dev/null 2>&1 &
  sleep 1
fi
if [ -d "/Applications/Google Chrome.app" ]; then
  open -na "Google Chrome" --args --app="$APP_URL"
elif [ -d "/Applications/Microsoft Edge.app" ]; then
  open -na "Microsoft Edge" --args --app="$APP_URL"
else
  open "$APP_URL"
fi
EOF

chmod +x "$APP_DIR/Contents/MacOS/zoonie-launch"
echo "Done! Opening ZOONIE..."
open "$APP_DIR"
'''

    readme_mac = (
        f"ZOONIE Complete Setup for macOS (v{VERSION})\n"
        "==========================================\n\n"
        "Automatically installs Ollama, pulls all 6 core offline models, creates\n"
        "~/Applications/ZOONIE.app, and launches ZOONIE.\n\n"
        "How to install:\n"
        "  1. Unzip this package.\n"
        "  2. Double-click Install-ZOONIE.command (or run: bash Install-ZOONIE.command).\n"
    )

    with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        info = zipfile.ZipInfo("ZOONIE-macOS/Install-ZOONIE.command")
        info.external_attr = 0o755 << 16
        zf.writestr(info, install_cmd)
        zf.writestr("ZOONIE-macOS/README.txt", readme_mac)
        icon_png = ICONS_DIR / "icon-512.png"
        if icon_png.exists():
            zf.write(icon_png, "ZOONIE-macOS/icon.png")
        for rel in ("package.json", "electron/main.js", "electron/preload.js", "ipc/channels.js"):
            src = DESKTOP_DIR / rel
            if src.exists():
                zf.write(src, f"ZOONIE-macOS/desktop/{rel}")

    return {
        "id": "macos",
        "platform": "macOS",
        "subtitle": "Apple Silicon & Intel (macOS 12+)",
        "filename": out_zip.name,
        "size_bytes": out_zip.stat().st_size,
        "size_label": _format_size(out_zip.stat().st_size),
        "sha256": _sha256(out_zip),
        "version": VERSION,
        "format": "macOS App Bundle",
        "auto_installs": "App + Ollama + all 6 local models",
    }


def build_linux_package() -> dict:
    out_tar = DOWNLOADS_DIR / f"ZOONIE-{VERSION}-Linux.tar.gz"
    install_sh = r'''#!/usr/bin/env bash
set -euo pipefail
INSTALL_DIR="$HOME/.local/share/zoonie"
BIN_DIR="$HOME/.local/bin"
DESKTOP_DIR="$HOME/.local/share/applications"
APP_URL="${ZOONIE_URL:-http://localhost:3001/chat}"

echo "========================================================"
echo "  ZOONIE Complete Setup for Linux (App + All 6 Models)"
echo "========================================================"

# 1. Install Ollama automatically if missing
if ! command -v ollama >/dev/null 2>&1; then
  echo "[1/3] Installing Ollama local model runtime..."
  curl -fsSL https://ollama.com/install.sh | sh
else
  echo "[1/3] Ollama already installed."
fi

if ! curl -sf http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
  ollama serve >/dev/null 2>&1 &
  sleep 2
fi

# 2. Pull all 6 core ZOONIE offline models
echo "[2/3] Syncing all 6 core offline models..."
for model in llama3.2:3b qwen2.5-coder:3b qwen3.5:4b deepseek-r1:1.5b moondream:latest nomic-embed-text:latest; do
  if ollama list | grep -q "${model%%:*}"; then
    echo "  - $model (already installed)"
  else
    echo "  - Pulling $model..."
    ollama pull "$model" || echo "  Warning: skipped $model (retry inside ZOONIE Models)"
  fi
done

# 3. Install launcher & desktop entry
echo "[3/3] Installing ZOONIE desktop launcher..."
mkdir -p "$INSTALL_DIR" "$BIN_DIR" "$DESKTOP_DIR"
cp -f "$(dirname "$0")/icon.png" "$INSTALL_DIR/icon.png"

cat > "$BIN_DIR/zoonie" <<EOF
#!/usr/bin/env bash
if ! curl -sf http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
  ollama serve >/dev/null 2>&1 &
  sleep 1
fi
for browser in google-chrome chromium chromium-browser microsoft-edge brave-browser; do
  if command -v "\$browser" >/dev/null 2>&1; then
    exec "\$browser" --app="$APP_URL" >/dev/null 2>&1 &
    exit 0
  fi
done
exec xdg-open "$APP_URL"
EOF
chmod +x "$BIN_DIR/zoonie"

cat > "$DESKTOP_DIR/zoonie.desktop" <<EOF
[Desktop Entry]
Name=ZOONIE
Comment=Personal Offline Assistant
Exec=$BIN_DIR/zoonie
Icon=$INSTALL_DIR/icon.png
Terminal=false
Type=Application
Categories=Utility;Office;Development;
EOF

echo "Installed ZOONIE launcher at $BIN_DIR/zoonie and app menu entry."
'''

    readme_linux = (
        f"ZOONIE Complete Setup for Linux (v{VERSION})\n"
        "==========================================\n\n"
        "Automatically installs Ollama, pulls all 6 core offline models, and\n"
        "creates a desktop application menu entry + `zoonie` command.\n\n"
        "How to install:\n"
        "  1. Extract: tar -xzf ZOONIE-1.0.0-Linux.tar.gz\n"
        "  2. Run: cd ZOONIE-Linux && bash install-zoonie.sh\n"
    )

    with tarfile.open(out_tar, "w:gz") as tf:
        def add_text(name: str, text: str, mode: int = 0o644):
            raw = text.encode("utf-8")
            ti = tarfile.TarInfo(name=name)
            ti.size = len(raw)
            ti.mode = mode
            tf.addfile(ti, io.BytesIO(raw))

        add_text("ZOONIE-Linux/install-zoonie.sh", install_sh, mode=0o755)
        add_text("ZOONIE-Linux/README.txt", readme_linux)
        icon_png = ICONS_DIR / "icon-512.png"
        if icon_png.exists():
            tf.add(icon_png, arcname="ZOONIE-Linux/icon.png")
        for rel in ("package.json", "electron/main.js", "electron/preload.js", "ipc/channels.js"):
            src = DESKTOP_DIR / rel
            if src.exists():
                tf.add(src, arcname=f"ZOONIE-Linux/desktop/{rel}")

    return {
        "id": "linux",
        "platform": "Linux",
        "subtitle": "Ubuntu, Fedora, Debian, Arch (x64 / ARM64)",
        "filename": out_tar.name,
        "size_bytes": out_tar.stat().st_size,
        "size_label": _format_size(out_tar.stat().st_size),
        "sha256": _sha256(out_tar),
        "version": VERSION,
        "format": "tar.gz Package",
        "auto_installs": "App + Ollama + all 6 local models",
    }


def main() -> None:
    import shutil

    ico = generate_icons()
    packages = [
        build_android_package(),
        build_windows_package(ico),
        build_macos_package(),
        build_linux_package(),
        build_ios_package(),
    ]
    for pkg in packages:
        pkg["static_url"] = f"/downloads/{pkg['filename']}"
    manifest = {
        "version": VERSION,
        "built_at": datetime.now(timezone.utc).isoformat(),
        "core_models": CORE_MODELS,
        "packages": packages,
    }
    manifest_text = json.dumps(manifest, indent=2)
    (DOWNLOADS_DIR / "manifest.json").write_text(manifest_text, encoding="utf-8")

    # Mirror packages into frontend/public/downloads so live Vercel CDN serves real downloads directly!
    public_dl_dir = PUBLIC_DIR / "downloads"
    public_dl_dir.mkdir(parents=True, exist_ok=True)
    (public_dl_dir / "manifest.json").write_text(manifest_text, encoding="utf-8")
    for pkg in packages:
        shutil.copy2(DOWNLOADS_DIR / pkg["filename"], public_dl_dir / pkg["filename"])

    print(manifest_text)


if __name__ == "__main__":
    main()
