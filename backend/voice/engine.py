from __future__ import annotations

import os
import platform
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path
from typing import Any

from backend.config import MODELS_STORAGE_DIR

VOICE_MODELS_DIR = MODELS_STORAGE_DIR / "voice"
VOICE_MODELS_DIR.mkdir(parents=True, exist_ok=True)

_SYS = platform.system()
_NO_WINDOW = 0x08000000 if _SYS == "Windows" else 0
_SYSTEM_VOICE_CACHE: list[str] | None = None
_SYSTEM_VOICE_LOCK = threading.Lock()

# Optional secondary voice directory if user has Piper voices in E:\ollama ai\Mark-LVIII
_EXTERNAL_PIPER_DIRS = [
    Path(r"E:\ollama ai\Mark-LVIII\providers\voices"),
]


def _powershell() -> str | None:
    return shutil.which("powershell") or shutil.which("pwsh")


def _list_piper_models() -> list[Path]:
    found: dict[str, Path] = {}
    for folder in [VOICE_MODELS_DIR, *_EXTERNAL_PIPER_DIRS]:
        if folder.exists():
            for p in sorted(folder.glob("*.onnx")):
                found.setdefault(p.stem, p)
    return list(found.values())


def list_system_voices(refresh: bool = False) -> list[str]:
    """List installed OS voices (Windows SAPI5 / macOS say / Linux espeak-ng), cached."""
    global _SYSTEM_VOICE_CACHE
    with _SYSTEM_VOICE_LOCK:
        if _SYSTEM_VOICE_CACHE is not None and not refresh:
            return list(_SYSTEM_VOICE_CACHE)

    voices: list[str] = []
    try:
        if _SYS == "Windows":
            ps = _powershell()
            if ps:
                proc = subprocess.run(
                    [
                        ps,
                        "-NoProfile",
                        "-NonInteractive",
                        "-Command",
                        "Add-Type -AssemblyName System.Speech; "
                        "(New-Object System.Speech.Synthesis.SpeechSynthesizer)"
                        ".GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name }",
                    ],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    timeout=15,
                    creationflags=_NO_WINDOW,
                )
                if proc.returncode == 0:
                    voices = [
                        line.strip()
                        for line in proc.stdout.decode("utf-8", "replace").splitlines()
                        if line.strip()
                    ]
        elif _SYS == "Darwin" and shutil.which("say"):
            proc = subprocess.run(["say", "-v", "?"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10)
            for line in proc.stdout.decode("utf-8", "replace").splitlines():
                name = line.split("  ")[0].strip()
                if name:
                    voices.append(name)
        else:
            exe = shutil.which("espeak-ng") or shutil.which("espeak")
            if exe:
                proc = subprocess.run([exe, "--voices"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10)
                for line in proc.stdout.decode("utf-8", "replace").splitlines()[1:]:
                    cols = line.split()
                    if len(cols) >= 4:
                        voices.append(cols[3])
    except Exception:
        voices = []

    with _SYSTEM_VOICE_LOCK:
        _SYSTEM_VOICE_CACHE = voices
    return list(voices)


def get_voice_status() -> dict[str, Any]:
    whisper_available = False
    try:
        import faster_whisper  # type: ignore  # noqa: F401
        whisper_available = True
    except ImportError:
        whisper_available = False

    piper_bin = shutil.which("piper")
    piper_models = _list_piper_models()
    piper_voices = [f"piper:{p.stem}" for p in piper_models]
    system_voices = list_system_voices()

    tts_engine = "piper" if (piper_bin and piper_voices) else ("system-sapi5" if system_voices else "browser-speech")
    all_voices = piper_voices + system_voices

    return {
        "stt": {
            "engine": "faster-whisper" if whisper_available else "browser-live-speech",
            "available": True,
            "whisper_installed": whisper_available,
            "browser_fallback": not whisper_available,
            "setup_hint": (
                None
                if whisper_available
                else "Live browser voice recognition is active now. For 100% offline Whisper dictation, install faster-whisper in backend/.venv."
            ),
        },
        "tts": {
            "engine": tts_engine,
            "binary_found": bool(piper_bin) or bool(system_voices),
            "voices": all_voices,
            "system_voices": system_voices,
            "piper_voices": piper_voices,
            "available": bool(all_voices),
            "voices_dir": str(VOICE_MODELS_DIR),
            "setup_hint": (
                None
                if all_voices
                else f"No local voices found. Place a Piper .onnx model in {VOICE_MODELS_DIR}."
            ),
        },
        "offline_only": True,
    }


def transcribe_audio_bytes(audio_bytes: bytes, suffix: str = ".webm", model_size: str = "base") -> str:
    try:
        from faster_whisper import WhisperModel  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "Local Whisper (faster-whisper) is not installed. Use live browser voice mode or install faster-whisper."
        ) from exc

    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(audio_bytes)
        tmp_path = Path(tmp.name)

    try:
        model = WhisperModel(model_size, device="cpu", compute_type="int8")
        segments, _ = model.transcribe(str(tmp_path), beam_size=3)
        return " ".join(seg.text.strip() for seg in segments).strip()
    finally:
        tmp_path.unlink(missing_ok=True)


def _synthesize_system_wav(text: str, voice_name: str | None = None, rate: int = 1) -> bytes:
    """
    Offline OS speech synthesis adapted from Mark-LVIII SystemTTS:
    Writes UTF-8 text to a temp file (avoiding shell code-page errors) and outputs WAV bytes.
    """
    td = tempfile.mkdtemp(prefix="zoonie_tts_")
    txt_file = os.path.join(td, "say.txt")
    wav_file = os.path.join(td, "say.wav")
    try:
        with open(txt_file, "w", encoding="utf-8") as f:
            f.write(text)

        if _SYS == "Windows":
            ps = _powershell()
            if not ps:
                raise RuntimeError("PowerShell not found for Windows SAPI5 TTS.")
            safe_voice = (voice_name or "").strip().replace("'", "''")
            select_stmt = f"$s.SelectVoice('{safe_voice}');" if safe_voice else ""
            clamped_rate = max(-10, min(10, int(rate)))
            script = (
                "Add-Type -AssemblyName System.Speech;"
                "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;"
                f"{select_stmt}"
                f"$s.Rate = {clamped_rate};"
                f"$t = [System.IO.File]::ReadAllText('{txt_file}', [System.Text.Encoding]::UTF8);"
                f"$s.SetOutputToWaveFile('{wav_file}');"
                "$s.Speak($t);"
                "$s.Dispose();"
            )
            proc = subprocess.run(
                [ps, "-NoProfile", "-NonInteractive", "-Command", script],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=60,
                creationflags=_NO_WINDOW,
            )
            if proc.returncode != 0:
                raise RuntimeError(proc.stderr.decode("utf-8", "replace")[:240] or "Windows SAPI5 TTS failed.")
        elif _SYS == "Darwin" and shutil.which("say"):
            args = ["say", "-f", txt_file, "-o", wav_file, "--data-format=LEI16@24000"]
            if voice_name:
                args[1:1] = ["-v", voice_name]
            proc = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60)
            if proc.returncode != 0:
                raise RuntimeError(proc.stderr.decode("utf-8", "replace")[:240] or "macOS say failed.")
        else:
            exe = shutil.which("espeak-ng") or shutil.which("espeak")
            if not exe:
                raise RuntimeError("No local system TTS engine available.")
            args = [exe, "-f", txt_file, "-w", wav_file]
            if voice_name:
                args += ["-v", voice_name]
            proc = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60)
            if proc.returncode != 0:
                raise RuntimeError(proc.stderr.decode("utf-8", "replace")[:240] or "espeak TTS failed.")

        with open(wav_file, "rb") as f:
            return f.read()
    finally:
        shutil.rmtree(td, ignore_errors=True)


def synthesize_local_wav(text: str, voice_name: str | None = None, rate: int = 1) -> bytes:
    """Synthesize offline WAV audio using Piper (if selected/installed) or Windows SAPI5 System.Speech."""
    clean = " ".join(text.split()).strip()
    if not clean:
        raise RuntimeError("Cannot synthesize empty text.")

    piper_bin = shutil.which("piper")
    piper_models = _list_piper_models()

    use_piper = False
    chosen_piper: Path | None = None
    if voice_name and voice_name.startswith("piper:"):
        target = voice_name.split(":", 1)[1]
        for p in piper_models:
            if p.stem == target or p.name == target:
                chosen_piper = p
                use_piper = bool(piper_bin)
                break
    elif not voice_name and piper_bin and piper_models:
        chosen_piper = piper_models[0]
        use_piper = True

    if use_piper and piper_bin and chosen_piper:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as tmp:
            out_path = Path(tmp.name)
        try:
            proc = subprocess.run(
                [piper_bin, "--model", str(chosen_piper), "--output_file", str(out_path)],
                input=clean.encode("utf-8"),
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=60,
                creationflags=_NO_WINDOW,
            )
            if proc.returncode != 0:
                raise RuntimeError(f"Piper TTS error: {proc.stderr.decode(errors='ignore')}")
            return out_path.read_bytes()
        finally:
            out_path.unlink(missing_ok=True)

    # Fallback / default: built-in OS offline TTS (Windows SAPI5 System.Speech)
    sys_voice = voice_name if (voice_name and not voice_name.startswith("piper:")) else None
    return _synthesize_system_wav(clean, voice_name=sys_voice, rate=rate)


# Backward-compatible alias
synthesize_piper_wav = synthesize_local_wav
