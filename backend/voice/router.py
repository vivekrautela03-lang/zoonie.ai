from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.auth.dependencies import get_current_user
from backend.database.engine import get_db
from backend.database.models import User
from backend.voice.agent import clean_for_speech, run_voice_agent_stream
from backend.voice.engine import get_voice_status, synthesize_local_wav, transcribe_audio_bytes
from backend.voice.jarvis_actions import (
    SCREENSHOTS_DIR,
    dismiss_user_reminder,
    execute_tool,
    list_user_reminders,
)

router = APIRouter(prefix="/api/voice", tags=["voice"])


class SynthesizeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=4000)
    voice: str | None = None
    rate: int = Field(default=1, ge=-10, le=10)


class VoiceTurn(BaseModel):
    role: str
    content: str


class VoiceAgentRequest(BaseModel):
    utterance: str = Field(..., min_length=1, max_length=4000)
    history: list[VoiceTurn] = Field(default_factory=list)
    model: str | None = None


class VoiceConfirmRequest(BaseModel):
    tool: str = Field(..., min_length=1, max_length=80)
    args: dict[str, Any] = Field(default_factory=dict)


@router.get("/status")
def voice_status(user: User = Depends(get_current_user)):
    return get_voice_status()


@router.post("/transcribe")
async def transcribe(
    audio: UploadFile = File(...),
    user: User = Depends(get_current_user),
):
    raw = await audio.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Audio recording is empty.")
    suffix = Path(audio.filename or "recording.webm").suffix or ".webm"
    try:
        text = await asyncio.to_thread(transcribe_audio_bytes, raw, suffix)
        return {"text": text, "engine": "faster-whisper"}
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))


@router.post("/synthesize")
async def synthesize(
    payload: SynthesizeRequest,
    user: User = Depends(get_current_user),
):
    try:
        clean = clean_for_speech(payload.text) or payload.text
        wav_bytes = await asyncio.to_thread(synthesize_local_wav, clean, payload.voice, payload.rate)
        return Response(content=wav_bytes, media_type="audio/wav")
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))


@router.post("/agent/stream")
async def voice_agent_stream(
    payload: VoiceAgentRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    async def event_gen():
        try:
            async for evt in run_voice_agent_stream(
                utterance=payload.utterance,
                history=[t.model_dump() for t in payload.history],
                model=payload.model,
                db=db,
                user_id=user.id,
            ):
                yield f"data: {json.dumps(evt)}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'error': str(exc)})}\n\n"

    return StreamingResponse(event_gen(), media_type="text/event-stream")


@router.post("/agent/confirm")
async def voice_agent_confirm(
    payload: VoiceConfirmRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = await asyncio.to_thread(
        execute_tool,
        payload.tool,
        payload.args,
        db=db,
        user_id=user.id,
        confirmed=True,
    )
    return {"action": res.to_dict(), "spoken_text": clean_for_speech(res.summary)}


@router.get("/reminders")
def get_reminders(user: User = Depends(get_current_user)):
    return {"reminders": list_user_reminders(user.id)}


@router.delete("/reminders/{rem_id}")
def delete_reminder(rem_id: str, user: User = Depends(get_current_user)):
    ok = dismiss_user_reminder(user.id, rem_id)
    return {"deleted": ok}


@router.get("/screenshots/{filename}")
def get_screenshot(filename: str):
    safe = Path(filename).name
    target = SCREENSHOTS_DIR / safe
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Screenshot not found.")
    return FileResponse(str(target), media_type="image/png")
