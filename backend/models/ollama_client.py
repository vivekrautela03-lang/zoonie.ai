from __future__ import annotations

import asyncio
import json
import time
from typing import Any, AsyncIterator
import httpx
from backend.config import OLLAMA_BASE_URL

# Curated catalog of popular local models users can choose to download via Ollama (never marked installed unless Ollama reports them)
RECOMMENDED_CATALOG: list[dict[str, Any]] = [
    # --- AGENTIC CODING (OpenCode-class) ---
    {
        "name": "qwen2.5-coder:3b",
        "category": "Agentic Coding",
        "family": "Qwen Coder",
        "size_label": "~1.9 GB",
        "ram_gb": 4,
        "gpu_note": "Fits 4GB VRAM GPU — blazing fast for OpenCode workflows",
        "description": "Ultra-fast local coding model tuned for multi-file edits, debugging, and scripts.",
    },
    {
        "name": "qwen2.5-coder:7b",
        "category": "Agentic Coding",
        "family": "Qwen Coder",
        "size_label": "~4.7 GB",
        "ram_gb": 8,
        "gpu_note": "Best coding quality on 8GB+ RAM or 6GB+ VRAM",
        "description": "Flagship local coding specialist rivaling cloud coding assistants offline.",
    },
    {
        "name": "devstral:latest",
        "category": "Agentic Coding",
        "family": "Mistral Devstral",
        "size_label": "~14 GB",
        "ram_gb": 16,
        "gpu_note": "Agentic SWE model — needs 16GB+ RAM",
        "description": "Purpose-built open-source agentic software engineering model for codebase tasks.",
    },
    {
        "name": "deepseek-coder-v2:16b",
        "category": "Agentic Coding",
        "family": "DeepSeek Coder",
        "size_label": "~8.9 GB",
        "ram_gb": 16,
        "gpu_note": "MoE coding powerhouse — 16GB+ RAM",
        "description": "Supports 338 programming languages with strong repository refactoring.",
    },
    {
        "name": "codellama:7b",
        "category": "Agentic Coding",
        "family": "CodeLlama",
        "size_label": "~3.8 GB",
        "ram_gb": 8,
        "gpu_note": "Solid all-around local code completion & Python/JS generation",
        "description": "Meta's classic open-source code generation model.",
    },
    # --- REASONING ---
    {
        "name": "qwen3.5:4b",
        "category": "Reasoning",
        "family": "Qwen 3.5",
        "size_label": "~3.3 GB",
        "ram_gb": 6,
        "gpu_note": "Fits 4GB VRAM GPU + 16GB RAM smoothly",
        "description": "Compact next-gen Qwen reasoning & coding model with 262K context window.",
    },
    {
        "name": "deepseek-r1:1.5b",
        "category": "Reasoning",
        "family": "DeepSeek R1",
        "size_label": "~1.1 GB",
        "ram_gb": 4,
        "gpu_note": "Runs ultra-fast on 4GB VRAM or CPU",
        "description": "Lightweight chain-of-thought reasoning distilled for laptops.",
    },
    {
        "name": "deepseek-r1:7b",
        "category": "Reasoning",
        "family": "DeepSeek R1",
        "size_label": "~4.7 GB",
        "ram_gb": 8,
        "gpu_note": "Strong math & multi-step logic on 8GB+ RAM",
        "description": "Step-by-step local reasoning model for math, logic, and architecture.",
    },
    # --- GENERAL PURPOSE ---
    {
        "name": "llama3.2:3b",
        "category": "General Purpose",
        "family": "Llama",
        "size_label": "~2.0 GB",
        "ram_gb": 4,
        "gpu_note": "Fits 4GB VRAM GPU — crisp instant replies",
        "description": "Fast, balanced general assistant by Meta.",
    },
    {
        "name": "gemma3:4b",
        "category": "General Purpose",
        "family": "Gemma 3",
        "size_label": "~3.3 GB",
        "ram_gb": 6,
        "gpu_note": "Multimodal vision + text on 4GB VRAM / 8GB RAM",
        "description": "Google's open Gemma 3 model supporting both text and image understanding.",
    },
    {
        "name": "phi4-mini",
        "category": "General Purpose",
        "family": "Phi-4",
        "size_label": "~2.5 GB",
        "ram_gb": 4,
        "gpu_note": "Dense reasoning in a compact 3.8B footprint",
        "description": "Microsoft's compact high-density reasoning and instruction model.",
    },
    # --- VISION (MULTIMODAL) ---
    {
        "name": "moondream:latest",
        "category": "Vision",
        "family": "Moondream",
        "size_label": "~1.7 GB",
        "ram_gb": 4,
        "gpu_note": "Ultra-lightweight offline Vision LLM — fits 4GB VRAM effortlessly",
        "description": "Fast local image understanding, OCR, and visual Q&A.",
    },
    {
        "name": "qwen2.5vl:3b",
        "category": "Vision",
        "family": "Qwen VL",
        "size_label": "~3.2 GB",
        "ram_gb": 6,
        "gpu_note": "Reads screenshots, charts & documents locally on 4GB VRAM",
        "description": "Vision-language model for analyzing uploaded images, UI mockups, and OCR.",
    },
    {
        "name": "llava:7b",
        "category": "Vision",
        "family": "LLaVA",
        "size_label": "~4.7 GB",
        "ram_gb": 8,
        "gpu_note": "Open-source multimodal image understanding",
        "description": "Understands photos, diagrams, and charts completely offline.",
    },
    # --- IMAGE GENERATION (OLLAMA NATIVE) ---
    {
        "name": "x/z-image-turbo",
        "category": "Image Generation",
        "family": "Z-Image Turbo",
        "size_label": "~4.5 GB",
        "ram_gb": 8,
        "gpu_note": "Free local Ollama native image generator (fast few-step)",
        "description": "Generate photorealistic and stylized images directly via local Ollama.",
    },
    {
        "name": "x/flux2-klein",
        "category": "Image Generation",
        "family": "FLUX Klein",
        "size_label": "~5.7 GB",
        "ram_gb": 8,
        "gpu_note": "Compact FLUX.2 local image generation via Ollama",
        "description": "High-aesthetic open-weight FLUX image generator running locally.",
    },
    # --- EMBEDDINGS (RAG) ---
    {
        "name": "nomic-embed-text",
        "category": "Embeddings",
        "family": "Nomic Embed",
        "size_label": "~274 MB",
        "ram_gb": 2,
        "gpu_note": "Tiny footprint; runs instantly on CPU",
        "description": "High-quality local embeddings for Document RAG & Memory recall.",
        "is_embedding_model": True,
    },
    {
        "name": "bge-m3",
        "category": "Embeddings",
        "family": "BGE",
        "size_label": "~1.2 GB",
        "ram_gb": 4,
        "gpu_note": "Multilingual dense retrieval embeddings",
        "description": "Multilingual embedding model for cross-language local documents.",
        "is_embedding_model": True,
    },
]

READY_LOCAL_PROFILES: list[dict[str, Any]] = [
    {
        "id": "zoonie:auto",
        "name": "ZOONIE Auto",
        "subtitle": "Smart offline router (Chat, Code, Image & Video)",
        "category": "Ready Offline",
        "mode": "auto",
        "temperature": 0.65,
        "system_addon": "",
    },
    {
        "id": "zoonie:coder",
        "name": "ZOONIE Coder",
        "subtitle": "OpenCode multi-file coding, Live Preview & Python/JS runner",
        "category": "Ready Offline",
        "mode": "code",
        "temperature": 0.2,
        "system_addon": "You are ZOONIE Coder, an elite local software engineer. Prioritize clean, complete, directly runnable code with zero placeholders.",
    },
    {
        "id": "zoonie:reasoner",
        "name": "ZOONIE Reasoner",
        "subtitle": "Deep analytical, math & architecture problem solver",
        "category": "Ready Offline",
        "mode": "chat",
        "temperature": 0.3,
        "system_addon": "Think carefully step by step, verify edge cases and math, and present a clear structured final answer.",
    },
    {
        "id": "zoonie:creative",
        "name": "ZOONIE Creative",
        "subtitle": "Writing, storytelling, brainstorming & copywriting",
        "category": "Ready Offline",
        "mode": "chat",
        "temperature": 0.9,
        "system_addon": "Be imaginative, vivid, eloquent, and original while keeping writing crisp and engaging.",
    },
    {
        "id": "zoonie:image",
        "name": "ZOONIE Image",
        "subtitle": "Instant local image & vector art generation inline in chat",
        "category": "Ready Offline",
        "mode": "image",
        "temperature": 0.6,
        "system_addon": "",
    },
    {
        "id": "zoonie:video",
        "name": "ZOONIE Video",
        "subtitle": "Instant local AI storyboard director & motion video creator",
        "category": "Ready Offline",
        "mode": "video",
        "temperature": 0.6,
        "system_addon": "",
    },
]

EMBEDDING_HINTS = ("embed", "bge", "minilm", "e5-", "nomic-embed", "snowflake-arctic-embed")


def is_embedding_model_name(name: str) -> bool:
    low = name.lower()
    return any(h in low for h in EMBEDDING_HINTS)


class OllamaClient:
    def __init__(self, base_url: str = OLLAMA_BASE_URL):
        self.base_url = base_url.rstrip("/")
        self._status_cache: tuple[float, dict[str, Any]] = (0.0, {})
        self._tags_cache: tuple[float, list[dict[str, Any]]] = (0.0, [])
        self._ctx_len_cache: dict[str, int | None] = {}

    def invalidate_cache(self) -> None:
        self._status_cache = (0.0, {})
        self._tags_cache = (0.0, [])

    async def check_status(self, force: bool = False) -> dict[str, Any]:
        now = time.monotonic()
        if not force and self._status_cache[1] and (now - self._status_cache[0]) < 10.0:
            return self._status_cache[1]
        try:
            async with httpx.AsyncClient(timeout=2.5, trust_env=False) as client:
                r = await client.get(f"{self.base_url}/api/version")
                if r.status_code == 200:
                    data = r.json()
                    res = {"running": True, "version": data.get("version", "unknown"), "url": self.base_url}
                    self._status_cache = (now, res)
                    return res
        except Exception as exc:
            return {"running": False, "version": None, "url": self.base_url, "error": str(exc)}
        return {"running": False, "version": None, "url": self.base_url}

    async def list_chat_model_names(self, force: bool = False) -> list[str]:
        """Ultra-fast model name discovery (~2ms cached) without slow per-model /api/show calls."""
        now = time.monotonic()
        if not force and self._tags_cache[1] and (now - self._tags_cache[0]) < 15.0:
            raw_models = self._tags_cache[1]
        else:
            async with httpx.AsyncClient(timeout=5.0, trust_env=False) as client:
                r = await client.get(f"{self.base_url}/api/tags")
                r.raise_for_status()
                raw_models = r.json().get("models", [])
                self._tags_cache = (now, raw_models)
        return [
            m.get("name", "")
            for m in raw_models
            if m.get("name") and not is_embedding_model_name(m.get("name", ""))
        ]

    async def warmup_default_model(self) -> None:
        """Pre-load the fastest general GPU model into VRAM on startup so turn 1 has zero cold-start delay."""
        try:
            st = await self.check_status()
            if not st.get("running"):
                return
            names = await self.list_chat_model_names()
            if not names:
                return
            target = next(
                (n for pref in ("llama3.2", "gemma3", "phi4", "qwen2.5-coder", "qwen3.5") for n in names if n.lower().startswith(pref)),
                names[0],
            )
            async with httpx.AsyncClient(timeout=25.0, trust_env=False) as client:
                await client.post(
                    f"{self.base_url}/api/chat",
                    json={"model": target, "messages": [], "keep_alive": "30m", "options": {"num_ctx": 4096}},
                )
        except Exception:
            pass

    async def list_installed_models(self) -> list[dict[str, Any]]:
        async with httpx.AsyncClient(timeout=8.0, trust_env=False) as client:
            r = await client.get(f"{self.base_url}/api/tags")
            r.raise_for_status()
            models = r.json().get("models", [])
            self._tags_cache = (time.monotonic(), models)

            running_names: set[str] = set()
            try:
                ps = await client.get(f"{self.base_url}/api/ps")
                if ps.status_code == 200:
                    running_names = {m.get("name", "") for m in ps.json().get("models", [])}
            except Exception:
                pass

            async def _fetch_ctx(name: str, digest: str) -> int | None:
                cache_key = f"{name}:{digest}"
                if cache_key in self._ctx_len_cache:
                    return self._ctx_len_cache[cache_key]
                ctx_val: int | None = None
                try:
                    show_r = await client.post(f"{self.base_url}/api/show", json={"name": name}, timeout=3.0)
                    if show_r.status_code == 200:
                        mi = show_r.json().get("model_info") or {}
                        for k, v in mi.items():
                            if k.endswith(".context_length") and isinstance(v, int):
                                ctx_val = v
                                break
                except Exception:
                    pass
                self._ctx_len_cache[cache_key] = ctx_val
                return ctx_val

            ctx_results = await asyncio.gather(
                *[_fetch_ctx(m.get("name", ""), m.get("digest") or "") for m in models],
                return_exceptions=True,
            )

            results: list[dict[str, Any]] = []
            for m, ctx_len in zip(models, ctx_results):
                name = m.get("name", "")
                details = m.get("details") or {}
                size_bytes = int(m.get("size") or 0)
                est_ram_gb = max(2, round((size_bytes / (1024**3)) * 1.45 + 1.0)) if size_bytes else 4

                results.append(
                    {
                        "name": name,
                        "family": details.get("family") or (details.get("families") or ["local"])[0],
                        "parameter_size": details.get("parameter_size") or "",
                        "quantization": details.get("quantization_level") or "unknown",
                        "size_bytes": size_bytes,
                        "context_length": ctx_len if isinstance(ctx_len, int) else None,
                        "digest": m.get("digest") or "",
                        "modified_at": m.get("modified_at") or "",
                        "is_installed": True,
                        "is_embedding_model": is_embedding_model_name(name),
                        "runtime_status": "loaded" if name in running_names else "ready",
                        "ram_gb": est_ram_gb,
                    }
                )
            return results

    async def get_running_models(self) -> list[dict[str, Any]]:
        try:
            async with httpx.AsyncClient(timeout=4.0, trust_env=False) as client:
                r = await client.get(f"{self.base_url}/api/ps")
                if r.status_code == 200:
                    return r.json().get("models", [])
        except Exception:
            pass
        return []

    async def pull_model_stream(self, name: str) -> AsyncIterator[dict[str, Any]]:
        async with httpx.AsyncClient(timeout=None, trust_env=False) as client:
            async with client.stream(
                "POST",
                f"{self.base_url}/api/pull",
                json={"name": name, "stream": True},
            ) as resp:
                if resp.status_code != 200:
                    text = await resp.aread()
                    raise RuntimeError(f"Ollama pull failed ({resp.status_code}): {text.decode(errors='ignore')}")
                async for line in resp.aiter_lines():
                    if not line.strip():
                        continue
                    try:
                        yield json.loads(line)
                    except json.JSONDecodeError:
                        continue

    async def delete_model(self, name: str) -> None:
        async with httpx.AsyncClient(timeout=15.0, trust_env=False) as client:
            r = await client.request("DELETE", f"{self.base_url}/api/delete", json={"name": name})
            if r.status_code not in (200, 204):
                raise RuntimeError(f"Failed to delete model '{name}': {r.text}")
            self.invalidate_cache()

    async def embed(self, model: str, texts: list[str]) -> list[list[float]]:
        async with httpx.AsyncClient(timeout=30.0, trust_env=False) as client:
            r = await client.post(
                f"{self.base_url}/api/embed",
                json={"model": model, "input": texts},
            )
            if r.status_code == 200:
                data = r.json()
                if "embeddings" in data:
                    return data["embeddings"]
            # Legacy Ollama embeddings fallback endpoint
            out: list[list[float]] = []
            for t in texts:
                r2 = await client.post(
                    f"{self.base_url}/api/embeddings",
                    json={"model": model, "prompt": t},
                )
                r2.raise_for_status()
                out.append(r2.json()["embedding"])
            return out

    async def chat_stream(
        self,
        model: str,
        messages: list[dict[str, Any]],
        options: dict[str, Any] | None = None,
        *,
        think: bool | None = None,
        keep_alive: str = "30m",
    ) -> AsyncIterator[dict[str, Any]]:
        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "stream": True,
            "keep_alive": keep_alive,
        }
        if think is not None:
            payload["think"] = think
        if options:
            payload["options"] = options

        started = time.perf_counter()
        tokens = 0
        async with httpx.AsyncClient(timeout=None, trust_env=False) as client:
            async with client.stream("POST", f"{self.base_url}/api/chat", json=payload) as resp:
                if resp.status_code != 200:
                    raw = await resp.aread()
                    raise RuntimeError(
                        f"Ollama inference error ({resp.status_code}): {raw.decode(errors='ignore')}"
                    )
                async for line in resp.aiter_lines():
                    if not line.strip():
                        continue
                    try:
                        chunk = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    msg = chunk.get("message") or {}
                    delta = msg.get("content") or ""
                    thinking = msg.get("thinking") or ""
                    if delta:
                        tokens += 1
                    elapsed_ms = int((time.perf_counter() - started) * 1000)
                    done = bool(chunk.get("done"))
                    eval_count = chunk.get("eval_count") or tokens
                    eval_duration_ns = chunk.get("eval_duration") or 0
                    tok_per_sec = (
                        round(eval_count / (eval_duration_ns / 1e9), 2)
                        if eval_duration_ns > 0
                        else (round(eval_count / max(elapsed_ms / 1000.0, 0.05), 2) if done else None)
                    )
                    yield {
                        "delta": delta,
                        "thinking": thinking,
                        "done": done,
                        "tokens": eval_count,
                        "latency_ms": elapsed_ms,
                        "tokens_per_second": tok_per_sec,
                    }


ollama_client = OllamaClient()
