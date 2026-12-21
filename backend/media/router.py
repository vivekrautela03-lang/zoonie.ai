from __future__ import annotations

import asyncio
import base64
from datetime import datetime, timezone
import io
import json
import math
from pathlib import Path
import re
import subprocess
import sys
from typing import Any
import uuid

import httpx
import imageio.v2 as imageio
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as SASession

from backend.auth.dependencies import get_current_user
from backend.config import MEDIA_DIR, OLLAMA_BASE_URL
from backend.database.engine import get_db
from backend.database.models import AppSetting, ModelPreference, User
from backend.models.ollama_client import ollama_client
from backend.services.web_service import generate_online_image_free, is_internet_available

router = APIRouter(prefix="/api/media", tags=["media"])

A1111_URL = "http://127.0.0.1:7860"
COMFYUI_URL = "http://127.0.0.1:8188"

FREE_MEDIA_MODELS = [
    {
        "id": "ollama:x/z-image-turbo",
        "name": "Z-Image Turbo (Ollama Native)",
        "type": "image",
        "engine": "ollama",
        "vram": "4-6 GB VRAM",
        "license": "Free / Open Weights",
        "description": "Fast few-step photorealistic & artistic image generator via local Ollama.",
    },
    {
        "id": "ollama:x/flux2-klein",
        "name": "FLUX.2 Klein (Ollama Native)",
        "type": "image",
        "engine": "ollama",
        "vram": "6-8 GB VRAM",
        "license": "Free / Open Weights",
        "description": "High-aesthetic FLUX family image generation running locally in Ollama.",
    },
    {
        "id": "diffusers:stabilityai/sdxl-turbo",
        "name": "SDXL-Turbo (1-4 Step Local)",
        "type": "image",
        "engine": "diffusers",
        "vram": "4 GB VRAM (fp16) or CPU",
        "license": "Free / Open Weights",
        "description": "Real-time 1 to 4 step local Stable Diffusion XL tuned for RTX 3050 laptops.",
    },
    {
        "id": "diffusers:Lykon/dreamshaper-8",
        "name": "DreamShaper 8 (SD 1.5)",
        "type": "image",
        "engine": "diffusers",
        "vram": "3-4 GB VRAM",
        "license": "Free / Open Weights",
        "description": "Versatile, crisp SD 1.5 checkpoint that runs effortlessly on 4GB GPUs.",
    },
    {
        "id": "vector:local-llm-svg",
        "name": "ZOONIE Local Vector & Illustration Studio",
        "type": "image",
        "engine": "ollama-svg",
        "vram": "Uses installed Ollama LLM (Ready Now)",
        "license": "100% Free & Offline Now",
        "description": "Generates crisp vector illustrations, icons, posters, and diagrams immediately with your installed Ollama model.",
    },
    {
        "id": "video:storyboard-motion",
        "name": "ZOONIE Offline AI Director & Motion Composer",
        "type": "video",
        "engine": "local-motion",
        "vram": "Works immediately on any CPU/GPU",
        "license": "100% Free & Offline Now",
        "description": "Directs multi-scene AI scripts locally and renders smooth Ken Burns animated videos from generated/uploaded frames.",
    },
    {
        "id": "diffusers:damo-vilab/text-to-video-ms-1.7b",
        "name": "ModelScope Text-to-Video 1.7B",
        "type": "video",
        "engine": "diffusers-video",
        "vram": "4-6 GB VRAM (fp16 + slicing)",
        "license": "Free / Open Weights",
        "description": "Open-source local text-to-video diffusion pipeline via HuggingFace Diffusers.",
    },
    {
        "id": "diffusers:Wan-AI/Wan2.1-T2V-1.3B-Diffusers",
        "name": "Wan 2.1 T2V 1.3B",
        "type": "video",
        "engine": "diffusers-video",
        "vram": "8 GB VRAM (or CPU offload)",
        "license": "Free / Apache 2.0",
        "description": "State-of-the-art compact open-source text-to-video model.",
    },
]

_diffusers_pipe_cache: dict[str, Any] = {}


def _user_media_dir(user_id: str, kind: str) -> Path:
    d = (MEDIA_DIR / user_id / kind).resolve()
    if not d.is_relative_to(MEDIA_DIR.resolve()):
        raise HTTPException(status_code=400, detail="Invalid media path.")
    d.mkdir(parents=True, exist_ok=True)
    return d


def _list_gallery(user_id: str, kind: str) -> list[dict[str, Any]]:
    d = _user_media_dir(user_id, kind)
    items: list[dict[str, Any]] = []
    for meta_file in sorted(d.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True):
        try:
            items.append(json.loads(meta_file.read_text(encoding="utf-8")))
        except Exception:
            continue
    return items


async def _check_http_local(url: str) -> bool:
    try:
        async with httpx.AsyncClient(timeout=1.2, trust_env=False) as client:
            r = await client.get(url)
            return r.status_code < 500
    except Exception:
        return False


def _check_diffusers_installed() -> dict[str, Any]:
    try:
        import torch  # type: ignore
        import diffusers  # type: ignore
        return {
            "installed": True,
            "torch_version": getattr(torch, "__version__", "ok"),
            "diffusers_version": getattr(diffusers, "__version__", "ok"),
            "cuda_available": bool(torch.cuda.is_available()),
            "gpu_name": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None,
        }
    except ImportError:
        return {
            "installed": False,
            "torch_version": None,
            "diffusers_version": None,
            "cuda_available": False,
            "gpu_name": None,
        }


@router.get("/status")
async def media_engines_status(user: User = Depends(get_current_user)):
    ollama_st = await ollama_client.check_status()
    ollama_models = await ollama_client.list_installed_models() if ollama_st["running"] else []
    ollama_image_models = [
        m["name"]
        for m in ollama_models
        if any(k in m["name"].lower() for k in ("flux", "z-image", "sdxl", "image", "diffusion"))
    ]
    a1111_ok = await _check_http_local(f"{A1111_URL}/sdapi/v1/sd-models")
    comfy_ok = await _check_http_local(f"{COMFYUI_URL}/system_stats")
    diffusers_info = _check_diffusers_installed()
    web_ok = await is_internet_available()

    return {
        "engines": {
            "web_flux": {
                "available": web_ok,
                "label": "Web FLUX / Turbo (Free Online when connected)",
            },
            "ollama_svg": {
                "available": ollama_st["running"] and len(ollama_models) > 0,
                "label": "ZOONIE Local Vector/SVG Engine (via Ollama)",
            },
            "ollama_image": {
                "available": len(ollama_image_models) > 0,
                "models": ollama_image_models,
                "label": "Ollama Native Image Generation",
            },
            "a1111": {
                "available": a1111_ok,
                "url": A1111_URL,
                "label": "Automatic1111 / Forge Local WebUI",
            },
            "comfyui": {
                "available": comfy_ok,
                "url": COMFYUI_URL,
                "label": "ComfyUI Local Server",
            },
            "diffusers": {
                **diffusers_info,
                "available": diffusers_info["installed"],
                "label": "Local PyTorch + HuggingFace Diffusers",
            },
            "local_motion_video": {
                "available": True,
                "label": "ZOONIE Offline AI Director & Motion Composer",
            },
        },
        "catalog": FREE_MEDIA_MODELS,
    }


@router.get("/gallery/{kind}")
def get_gallery(kind: str, user: User = Depends(get_current_user)):
    if kind not in ("images", "videos"):
        raise HTTPException(status_code=400, detail="Invalid media gallery type.")
    return {"items": _list_gallery(user.id, kind)}


@router.get("/file/{kind}/{filename}")
def serve_media_file(kind: str, filename: str, user: User = Depends(get_current_user)):
    if kind not in ("images", "videos"):
        raise HTTPException(status_code=400, detail="Invalid media type.")
    base = _user_media_dir(user.id, kind)
    target = (base / Path(filename).name).resolve()
    if not target.is_relative_to(base) or not target.exists():
        raise HTTPException(status_code=404, detail="Media file not found.")
    return FileResponse(str(target))


@router.delete("/file/{kind}/{item_id}")
def delete_media_item(kind: str, item_id: str, user: User = Depends(get_current_user)):
    if kind not in ("images", "videos"):
        raise HTTPException(status_code=400, detail="Invalid media type.")
    base = _user_media_dir(user.id, kind)
    meta_path = (base / f"{Path(item_id).name}.json").resolve()
    if meta_path.is_relative_to(base) and meta_path.exists():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            media_file = (base / Path(meta.get("filename", "")).name).resolve()
            if media_file.is_relative_to(base) and media_file.exists():
                media_file.unlink(missing_ok=True)
        except Exception:
            pass
        meta_path.unlink(missing_ok=True)
    return {"ok": True}


class EnhancePromptRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=2000)
    kind: str = "image"
    style: str = "cinematic"


@router.post("/enhance-prompt")
async def enhance_prompt(
    payload: EnhancePromptRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    st = await ollama_client.check_status()
    if not st["running"]:
        raise HTTPException(status_code=503, detail="Ollama runtime is not running.")
    installed = await ollama_client.list_installed_models()
    chat_models = [m["name"] for m in installed if not m["is_embedding_model"]]
    if not chat_models:
        raise HTTPException(status_code=503, detail="No local Ollama model installed.")
    pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
    model = (pref.default_model if pref and pref.default_model in chat_models else chat_models[0])

    messages = [
        {
            "role": "system",
            "content": (
                f"You are an expert prompt engineer for local open-source {payload.kind} generation models. "
                f"Rewrite the user's idea into ONE rich, vivid, detailed {payload.style} prompt with lighting, composition, lens/art details. "
                "Output ONLY the final prompt text with no quotes or preamble."
            ),
        },
        {"role": "user", "content": payload.prompt},
    ]
    out = ""
    async for ch in ollama_client.chat_stream(model, messages, options={"temperature": 0.7, "num_predict": 220}):
        out += ch["delta"]
    return {"enhanced_prompt": out.strip(), "model": model}


class ImageGenRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=4000)
    negative_prompt: str = ""
    engine: str = "auto"  # auto | web-flux | ollama-svg | ollama | a1111 | diffusers
    model_id: str = "stabilityai/sdxl-turbo"
    width: int = Field(default=768, ge=256, le=1024)
    height: int = Field(default=768, ge=256, le=1024)
    steps: int = Field(default=4, ge=1, le=40)
    style: str = "modern"
    use_web: bool = True


def _extract_svg(text: str) -> str | None:
    m = re.search(r"<svg[\s\S]*?</svg>", text, re.IGNORECASE)
    return m.group(0) if m else None


@router.post("/images/generate")
async def generate_image(
    payload: ImageGenRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    img_dir = _user_media_dir(user.id, "images")
    item_id = str(uuid.uuid4())
    engine = payload.engine

    # Auto-select best available REAL engine (local GPU diffusion -> free Web FLUX when online -> local Vector SVG offline)
    if engine == "auto":
        if await _check_http_local(f"{A1111_URL}/sdapi/v1/sd-models"):
            engine = "a1111"
        elif _check_diffusers_installed()["installed"]:
            engine = "diffusers"
        else:
            st = await ollama_client.check_status()
            models = await ollama_client.list_installed_models() if st["running"] else []
            ollama_img = [
                m["name"] for m in models if any(k in m["name"].lower() for k in ("flux", "z-image", "sdxl"))
            ]
            if ollama_img:
                engine = "ollama"
                payload.model_id = ollama_img[0]
            elif payload.use_web and await is_internet_available():
                engine = "web-flux"
            else:
                engine = "ollama-svg"

    if engine == "web-flux":
        try:
            styled_prompt = (
                f"{payload.prompt}, {payload.style} style, high detail, crisp lighting"
                if payload.style and payload.style.lower() != "original"
                else payload.prompt
            )
            img_bytes, engine_label = await generate_online_image_free(
                styled_prompt, width=payload.width, height=payload.height
            )
            filename = f"{item_id}.png"
            (img_dir / filename).write_bytes(img_bytes)
        except Exception:
            # Seamless fallback to local offline Vector/SVG if online generator is down/rate-limited
            engine = "ollama-svg"

    if engine == "web-flux":
        pass
    elif engine == "a1111":
        async with httpx.AsyncClient(timeout=180.0, trust_env=False) as client:
            r = await client.post(
                f"{A1111_URL}/sdapi/v1/txt2img",
                json={
                    "prompt": payload.prompt,
                    "negative_prompt": payload.negative_prompt,
                    "width": payload.width,
                    "height": payload.height,
                    "steps": payload.steps,
                },
            )
            if r.status_code != 200:
                raise HTTPException(status_code=502, detail=f"A1111 error: {r.text[:300]}")
            b64 = r.json()["images"][0]
            img_bytes = base64.b64decode(b64)
            filename = f"{item_id}.png"
            (img_dir / filename).write_bytes(img_bytes)
            engine_label = "Automatic1111 / Forge Local"

    elif engine == "ollama":
        async with httpx.AsyncClient(timeout=240.0, trust_env=False) as client:
            r = await client.post(
                f"{OLLAMA_BASE_URL}/api/generate",
                json={"model": payload.model_id, "prompt": payload.prompt, "stream": False},
            )
            if r.status_code != 200:
                raise HTTPException(status_code=502, detail=f"Ollama image model error: {r.text[:300]}")
            data = r.json()
            img_b64 = data.get("image") or (data.get("images") or [None])[0]
            if not img_b64:
                raise HTTPException(
                    status_code=400,
                    detail=f"Model '{payload.model_id}' did not return image bytes. Pull an Ollama image model such as x/z-image-turbo.",
                )
            filename = f"{item_id}.png"
            (img_dir / filename).write_bytes(base64.b64decode(img_b64))
            engine_label = f"Ollama ({payload.model_id})"

    elif engine == "diffusers":
        if not _check_diffusers_installed()["installed"]:
            raise HTTPException(
                status_code=503,
                detail="Local PyTorch + Diffusers is not installed yet. Click 'Install Local Diffusers Engine' or switch to Local Vector/SVG mode.",
            )

        def _run_diffusers() -> bytes:
            import torch  # type: ignore
            from diffusers import AutoPipelineForText2Image  # type: ignore

            model_key = payload.model_id.replace("diffusers:", "")
            pipe = _diffusers_pipe_cache.get(model_key)
            if pipe is None:
                device = "cuda" if torch.cuda.is_available() else "cpu"
                dtype = torch.float16 if device == "cuda" else torch.float32
                pipe = AutoPipelineForText2Image.from_pretrained(model_key, torch_dtype=dtype)
                if device == "cuda":
                    pipe.enable_attention_slicing()
                    pipe = pipe.to("cuda")
                _diffusers_pipe_cache[model_key] = pipe

            guidance = 0.0 if "turbo" in model_key.lower() else 7.5
            result = pipe(
                prompt=payload.prompt,
                negative_prompt=payload.negative_prompt or None,
                width=payload.width,
                height=payload.height,
                num_inference_steps=payload.steps,
                guidance_scale=guidance,
            ).images[0]
            buf = io.BytesIO()
            result.save(buf, format="PNG")
            return buf.getvalue()

        img_bytes = await asyncio.to_thread(_run_diffusers)
        filename = f"{item_id}.png"
        (img_dir / filename).write_bytes(img_bytes)
        engine_label = f"Local Diffusers ({payload.model_id})"

    elif engine == "ollama-svg":
        st = await ollama_client.check_status()
        if not st["running"]:
            raise HTTPException(status_code=503, detail="Local Ollama runtime is not running.")
        installed = await ollama_client.list_installed_models()
        chat_models = [m["name"] for m in installed if not m["is_embedding_model"]]
        if not chat_models:
            raise HTTPException(status_code=503, detail="No local Ollama model installed.")
        pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
        llm = pref.default_model if pref and pref.default_model in chat_models else chat_models[0]

        svg_prompt = (
            f"Create a rich, detailed, aesthetically stunning standalone SVG illustration ({payload.width}x{payload.height}, "
            f"viewBox=\"0 0 {payload.width} {payload.height}\") in '{payload.style}' style for: {payload.prompt}.\n"
            "Use layered gradients (<defs><linearGradient>/<radialGradient>), clean geometric shapes, depth, lighting, and balanced composition. "
            "Output ONLY valid <svg ...>...</svg> markup with no markdown fences and no explanation."
        )
        raw_out = ""
        async for ch in ollama_client.chat_stream(
            llm,
            [
                {"role": "system", "content": "You are an expert SVG vector illustrator. Return only valid standalone <svg>...</svg> code."},
                {"role": "user", "content": svg_prompt},
            ],
            options={"temperature": 0.6, "num_predict": 2400},
        ):
            raw_out += ch["delta"]

        svg_code = _extract_svg(raw_out)
        if not svg_code:
            raise HTTPException(
                status_code=500,
                detail="Local model did not output valid SVG markup. Try simplifying your prompt or installing SDXL-Turbo.",
            )
        filename = f"{item_id}.svg"
        (img_dir / filename).write_text(svg_code, encoding="utf-8")
        engine_label = f"Local Vector SVG ({llm})"
    else:
        raise HTTPException(status_code=400, detail=f"Unknown image engine '{engine}'.")

    meta = {
        "id": item_id,
        "filename": filename,
        "url": f"/api/media/file/images/{filename}",
        "prompt": payload.prompt,
        "engine": engine_label,
        "width": payload.width,
        "height": payload.height,
        "style": payload.style,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    (img_dir / f"{item_id}.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return {"item": meta}


class VideoGenRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=3000)
    scenes_count: int = Field(default=3, ge=2, le=5)
    duration_sec: int = Field(default=9, ge=4, le=20)
    aspect: str = "16:9"  # 16:9 | 1:1 | 9:16
    image_filenames: list[str] = Field(default_factory=list)
    use_web: bool = True
    show_captions: bool = True


def _ease_in_out(t: float) -> float:
    return t * t * (3.0 - 2.0 * t)


def _render_scene_frame_from_image(
    base_img: Image.Image,
    width: int,
    height: int,
    t: float,
    motion: str,
) -> Image.Image:
    """Apply silky-smooth Ken Burns camera movement (zoom/pan) on a high-res AI image."""
    e = _ease_in_out(t)
    sw, sh = base_img.size
    target_ratio = width / height

    if motion == "zoom_out":
        zoom = 1.18 - 0.14 * e
        pan_x = 0.5 + 0.12 * (e - 0.5)
        pan_y = 0.5
    elif motion == "pan_right":
        zoom = 1.14
        pan_x = 0.15 + 0.70 * e
        pan_y = 0.5
    elif motion == "pan_left":
        zoom = 1.14
        pan_x = 0.85 - 0.70 * e
        pan_y = 0.5
    else:  # zoom_in
        zoom = 1.03 + 0.15 * e
        pan_x = 0.5 - 0.10 * (e - 0.5)
        pan_y = 0.48 + 0.04 * e

    if sw / sh > target_ratio:
        crop_h = max(16, int(sh / zoom))
        crop_w = min(sw, int(crop_h * target_ratio))
    else:
        crop_w = max(16, int(sw / zoom))
        crop_h = min(sh, int(crop_w / target_ratio))

    max_dx = max(0, sw - crop_w)
    max_dy = max(0, sh - crop_h)
    left = int(max_dx * max(0.0, min(1.0, pan_x)))
    top = int(max_dy * max(0.0, min(1.0, pan_y)))
    return base_img.crop((left, top, left + crop_w, top + crop_h)).resize(
        (width, height), Image.Resampling.LANCZOS
    )


def _render_cinematic_mp4(
    scenes: list[dict[str, str]],
    scene_images: list[Image.Image | None],
    out_path: Path,
    width: int,
    height: int,
    duration_sec: int,
    show_captions: bool = True,
    fps: int = 24,
) -> None:
    """Encode a real 24fps H.264 MP4 video with Ken Burns camera motion, smooth crossfades, and cinematic subtitles."""
    # Ensure H.264-compatible even dimensions (divisible by 16)
    width = (width // 16) * 16
    height = (height // 16) * 16

    palettes = [
        ((15, 23, 42), (99, 102, 241)),
        ((17, 24, 39), (16, 185, 129)),
        ((24, 24, 37), (168, 85, 247)),
        ((28, 25, 23), (245, 158, 11)),
        ((15, 23, 42), (14, 165, 233)),
    ]
    motions = ["zoom_in", "pan_right", "zoom_out", "pan_left"]

    try:
        font_title = ImageFont.truetype("arialbd.ttf", max(18, width // 34))
        font_sub = ImageFont.truetype("arial.ttf", max(13, width // 48))
    except Exception:
        try:
            font_title = ImageFont.truetype("arial.ttf", max(18, width // 34))
            font_sub = ImageFont.truetype("arial.ttf", max(13, width // 48))
        except Exception:
            font_title = ImageFont.load_default()
            font_sub = ImageFont.load_default()

    sec_per_scene = max(2.2, duration_sec / max(1, len(scenes)))
    n_frames = max(24, int(fps * sec_per_scene))
    fade_frames = min(10, n_frames // 4)

    scene_clips: list[list[np.ndarray]] = []
    for idx, scene in enumerate(scenes):
        c1, c2 = palettes[idx % len(palettes)]
        motion = motions[idx % len(motions)]
        src_img = scene_images[idx] if idx < len(scene_images) else None
        title = (scene.get("title") or f"Scene {idx + 1}")[:44]
        caption = (scene.get("caption") or "")[:96]

        clip: list[np.ndarray] = []
        for f_i in range(n_frames):
            t = f_i / max(1, n_frames - 1)
            if src_img is not None:
                frame = _render_scene_frame_from_image(src_img, width, height, t, motion)
            else:
                frame = Image.new("RGB", (width, height), c1)
                draw_bg = ImageDraw.Draw(frame, "RGBA")
                for y in range(0, height, 4):
                    ratio = y / height
                    r = int(c1[0] * (1 - ratio) + c2[0] * ratio * 0.55)
                    g = int(c1[1] * (1 - ratio) + c2[1] * ratio * 0.55)
                    b = int(c1[2] * (1 - ratio) + c2[2] * ratio * 0.55)
                    draw_bg.rectangle([(0, y), (width, y + 4)], fill=(r, g, b, 255))
                orb_x = int(width * (0.25 + 0.5 * t))
                orb_y = int(height * (0.4 + 0.12 * math.sin(t * math.pi * 2)))
                rad = int(min(width, height) * 0.34)
                draw_bg.ellipse(
                    [(orb_x - rad, orb_y - rad), (orb_x + rad, orb_y + rad)],
                    fill=(c2[0], c2[1], c2[2], 75),
                )

            if show_captions and (title or caption):
                draw = ImageDraw.Draw(frame, "RGBA")
                bar_h = int(height * 0.22)
                # Soft gradient fade bar at bottom
                for gy in range(bar_h):
                    alpha = int(185 * (gy / max(1, bar_h)))
                    draw.line([(0, height - bar_h + gy), (width, height - bar_h + gy)], fill=(8, 10, 16, alpha))
                draw.text((22, height - bar_h + int(bar_h * 0.28)), title, fill=(255, 255, 255, 245), font=font_title)
                if caption:
                    draw.text((22, height - bar_h + int(bar_h * 0.62)), caption, fill=(215, 222, 235, 235), font=font_sub)

            clip.append(np.asarray(frame, dtype=np.uint8))
        scene_clips.append(clip)

    # Assemble final frame stream with smooth crossfade dissolves
    writer = imageio.get_writer(
        str(out_path),
        fps=fps,
        codec="libx264",
        pixelformat="yuv420p",
        quality=7,
        macro_block_size=16,
    )
    try:
        for s_idx, clip in enumerate(scene_clips):
            start_i = fade_frames if s_idx > 0 else 0
            end_i = len(clip) - fade_frames if s_idx < len(scene_clips) - 1 else len(clip)
            for i in range(start_i, end_i):
                writer.append_data(clip[i])
            if s_idx < len(scene_clips) - 1:
                next_clip = scene_clips[s_idx + 1]
                for f_i in range(fade_frames):
                    alpha = (f_i + 1) / (fade_frames + 1)
                    a = clip[len(clip) - fade_frames + f_i].astype(np.float32)
                    b = next_clip[f_i].astype(np.float32)
                    blended = np.clip(a * (1.0 - alpha) + b * alpha, 0, 255).astype(np.uint8)
                    writer.append_data(blended)
    finally:
        writer.close()


@router.post("/videos/generate")
async def generate_video(
    payload: VideoGenRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
    progress_cb=None,
):
    vid_dir = _user_media_dir(user.id, "videos")
    img_dir = _user_media_dir(user.id, "images")
    item_id = str(uuid.uuid4())

    dims = {"16:9": (768, 432), "1:1": (576, 576), "9:16": (432, 768)}
    width, height = dims.get(payload.aspect, (768, 432))

    async def notify(msg: str):
        if progress_cb:
            try:
                await progress_cb(msg)
            except Exception:
                pass

    # Step 1: Use local Ollama LLM to direct real multi-scene cinematic storyboard
    await notify("Step 1/3: Directing cinematic scenes...")
    scenes: list[dict[str, str]] = []
    st = await ollama_client.check_status()
    if st["running"]:
        installed = await ollama_client.list_installed_models()
        chat_models = [m["name"] for m in installed if not m["is_embedding_model"]]
        if chat_models:
            pref = db.query(ModelPreference).filter_by(user_id=user.id).first()
            llm = pref.default_model if pref and pref.default_model in chat_models else chat_models[0]
            director_prompt = (
                f"Create a {payload.scenes_count}-scene cinematic video storyboard for: {payload.prompt}\n"
                'Return ONLY a JSON array of objects like: [{"title": "Opening Shot", "caption": "Short cinematic subtitle", "visual": "Detailed photorealistic camera shot description for image generation"}]'
            )
            raw = ""
            try:
                async for ch in ollama_client.chat_stream(
                    llm,
                    [
                        {"role": "system", "content": "Output valid JSON array only. No markdown fences."},
                        {"role": "user", "content": director_prompt},
                    ],
                    options={"temperature": 0.6, "num_predict": 650},
                ):
                    raw += ch["delta"]
                arr_match = re.search(r"\[[\s\S]*\]", raw)
                if arr_match:
                    parsed = json.loads(arr_match.group(0))
                    if isinstance(parsed, list) and parsed:
                        scenes = [
                            {
                                "title": str(s.get("title", f"Scene {i+1}")),
                                "caption": str(s.get("caption", "")),
                                "visual": str(s.get("visual", payload.prompt)),
                            }
                            for i, s in enumerate(parsed[: payload.scenes_count])
                        ]
            except Exception:
                pass

    if not scenes:
        shot_angles = [
            "wide establishing cinematic shot, golden hour lighting, ultra detailed 8k film still",
            "dramatic close-up tracking shot, shallow depth of field, atmospheric volumetric light",
            "epic aerial finale shot, glowing reflections, cinematic color grading",
            "dynamic low-angle action shot, moody rim lighting, photorealistic",
            "serene wide panorama, rich cinematic textures, film grain",
        ]
        scenes = [
            {
                "title": f"Scene {i + 1}",
                "caption": payload.prompt[:90],
                "visual": f"{payload.prompt}, {shot_angles[i % len(shot_angles)]}",
            }
            for i in range(payload.scenes_count)
        ]

    # Step 2: Acquire real visual frames for each scene (user gallery images -> OR parallel free Web FLUX scenes!)
    scene_images: list[Image.Image | None] = [None] * len(scenes)
    used_online_flux = False

    user_imgs: list[Image.Image] = []
    for fname in payload.image_filenames:
        p = (img_dir / Path(fname).name).resolve()
        if p.is_relative_to(img_dir) and p.exists() and p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}:
            try:
                user_imgs.append(Image.open(p).convert("RGB"))
            except Exception:
                pass

    if user_imgs:
        for i in range(len(scenes)):
            scene_images[i] = user_imgs[i % len(user_imgs)]
    elif payload.use_web and await is_internet_available():
        # Generate photorealistic scenes sequentially with distinct seeds to respect free Pollinations rate limits
        for idx, sc in enumerate(scenes):
            await notify(f"Step 2/3: Rendering photorealistic AI scene {idx + 1}/{len(scenes)} via Web FLUX...")
            shot_prompt = (
                f"{sc.get('visual') or payload.prompt}, cinematic film still, photorealistic, "
                f"dramatic lighting, rich detail"
            )
            try:
                raw_bytes, _ = await generate_online_image_free(
                    shot_prompt, width=width, height=height, seed=1000 + idx * 137
                )
                with Image.open(io.BytesIO(raw_bytes)) as im:
                    scene_images[idx] = im.convert("RGB").copy()
                    used_online_flux = True
            except Exception:
                scene_images[idx] = None

        # If at least one photorealistic scene succeeded, reuse it with a different camera angle for any missed scene so there are zero plain fallback frames
        valid_imgs = [im for im in scene_images if im is not None]
        if valid_imgs:
            for idx in range(len(scene_images)):
                if scene_images[idx] is None:
                    scene_images[idx] = valid_imgs[idx % len(valid_imgs)]

    # Step 3: Encode real 24fps H.264 MP4 video with Ken Burns camera motion & crossfades
    await notify("Step 3/3: Encoding 24fps H.264 MP4 video...")
    filename = f"{item_id}.mp4"
    out_path = vid_dir / filename
    await asyncio.to_thread(
        _render_cinematic_mp4,
        scenes,
        scene_images,
        out_path,
        width,
        height,
        payload.duration_sec,
        payload.show_captions,
        24,
    )

    engine_label = (
        "Web FLUX Cinema MP4 (Free Online)"
        if used_online_flux
        else ("Local Frame Cinema MP4" if user_imgs else "ZOONIE Offline Motion MP4")
    )

    meta = {
        "id": item_id,
        "filename": filename,
        "url": f"/api/media/file/videos/{filename}",
        "prompt": payload.prompt,
        "scenes": scenes,
        "width": width,
        "height": height,
        "duration_sec": payload.duration_sec,
        "format": "mp4",
        "engine": engine_label,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    (vid_dir / f"{item_id}.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return {"item": meta}


@router.post("/images/upload")
async def upload_gallery_image(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
):
    img_dir = _user_media_dir(user.id, "images")
    ext = Path(file.filename or "image.png").suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp"}:
        raise HTTPException(status_code=400, detail="Only PNG, JPG, and WebP images supported.")
    raw = await file.read()
    item_id = str(uuid.uuid4())
    filename = f"{item_id}{ext}"
    (img_dir / filename).write_bytes(raw)
    with Image.open(io.BytesIO(raw)) as im:
        w, h = im.size
    meta = {
        "id": item_id,
        "filename": filename,
        "url": f"/api/media/file/images/{filename}",
        "prompt": f"Uploaded: {Path(file.filename or filename).name}",
        "engine": "Local Upload",
        "width": w,
        "height": h,
        "style": "original",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    (img_dir / f"{item_id}.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return {"item": meta}
