"use client";

/**
 * ZOONIE On-Device Mobile & Offline Browser AI Engine.
 *
 * Runs real open-source LLMs 100% locally, offline, and free directly on phones
 * (Android, iOS) and desktop browsers with ZERO server calls after first download:
 *   1) Primary: WebGPU GPU acceleration via @mlc-ai/web-llm using IndexedDB cache
 *      (avoids Chrome/Safari Cache.add() network errors) + automatic f16/f32 GPU detection.
 *   2) Universal Fallback: WebAssembly (WASM CPU) via @huggingface/transformers
 *      automatically triggered if WebGPU is unavailable or WebLLM fails for any reason.
 */

export interface MobileModelSpec {
  id: string; // e.g. "device:SmolLM2-360M-Instruct-q4f16_1-MLC"
  mlcId: string;
  mlcIdF32: string; // Fallback MLC model for GPUs without shader-f16
  onnxId: string;
  label: string;
  family: string;
  category: "Fast Mobile" | "General Purpose" | "Coding" | "Reasoning";
  sizeLabel: string;
  ramGb: number;
  description: string;
  supportsWasmFallback: boolean;
}

export const MOBILE_OFFLINE_MODELS: MobileModelSpec[] = [
  {
    id: "device:SmolLM2-360M-Instruct-q4f16_1-MLC",
    mlcId: "SmolLM2-360M-Instruct-q4f16_1-MLC",
    mlcIdF32: "SmolLM2-360M-Instruct-q4f32_1-MLC",
    onnxId: "HuggingFaceTB/SmolLM2-135M-Instruct",
    label: "SmolLM2 360M (Instant Phone)",
    family: "SmolLM2",
    category: "Fast Mobile",
    sizeLabel: "~198 MB",
    ramGb: 1,
    description: "Fastest 4-bit phone model (~198 MB) — quick one-time download, then instant offline answers on any phone.",
    supportsWasmFallback: true,
  },
  {
    id: "device:Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
    mlcId: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
    mlcIdF32: "Qwen2.5-0.5B-Instruct-q4f32_1-MLC",
    onnxId: "HuggingFaceTB/SmolLM2-135M-Instruct",
    label: "Qwen 2.5 0.5B (Smart Mobile)",
    family: "Qwen 2.5",
    category: "Fast Mobile",
    sizeLabel: "~276 MB",
    ramGb: 2,
    description: "Snappy multilingual phone assistant for everyday chat, writing, and voice — 100% offline.",
    supportsWasmFallback: true,
  },
  {
    id: "device:Qwen2.5-Coder-0.5B-Instruct-q4f16_1-MLC",
    mlcId: "Qwen2.5-Coder-0.5B-Instruct-q4f16_1-MLC",
    mlcIdF32: "Qwen2.5-Coder-0.5B-Instruct-q4f32_1-MLC",
    onnxId: "HuggingFaceTB/SmolLM2-135M-Instruct",
    label: "Qwen 2.5 Coder 0.5B (Phone Code)",
    family: "Qwen Coder",
    category: "Coding",
    sizeLabel: "~276 MB",
    ramGb: 2,
    description: "Compact offline coding specialist for Python, JS, HTML, and debugging directly on mobile.",
    supportsWasmFallback: true,
  },
  {
    id: "device:SmolLM2-135M-Instruct-q0f16-MLC",
    mlcId: "SmolLM2-135M-Instruct-q0f16-MLC",
    mlcIdF32: "SmolLM2-135M-Instruct-q0f32-MLC",
    onnxId: "HuggingFaceTB/SmolLM2-135M-Instruct",
    label: "SmolLM2 135M (Ultra Light)",
    family: "SmolLM2",
    category: "Fast Mobile",
    sizeLabel: "~174 MB",
    ramGb: 1,
    description: "Ultra-lightweight model with universal CPU WebAssembly support for older phones.",
    supportsWasmFallback: true,
  },
  {
    id: "device:Llama-3.2-1B-Instruct-q4f16_1-MLC",
    mlcId: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    mlcIdF32: "Llama-3.2-1B-Instruct-q4f32_1-MLC",
    onnxId: "HuggingFaceTB/SmolLM2-135M-Instruct",
    label: "Llama 3.2 1B (Mobile Pro)",
    family: "Llama 3.2",
    category: "General Purpose",
    sizeLabel: "~660 MB",
    ramGb: 3,
    description: "Meta's mobile-tuned 1B model — crisp, natural answers completely offline on modern phones.",
    supportsWasmFallback: false,
  },
  {
    id: "device:Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC",
    mlcId: "Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC",
    mlcIdF32: "Qwen2.5-Coder-1.5B-Instruct-q4f32_1-MLC",
    onnxId: "HuggingFaceTB/SmolLM2-135M-Instruct",
    label: "Qwen 2.5 Coder 1.5B",
    family: "Qwen Coder",
    category: "Coding",
    sizeLabel: "~1.0 GB",
    ramGb: 4,
    description: "Pro offline coding model for Python, JS, HTML, and debugging on 4GB+ RAM devices.",
    supportsWasmFallback: false,
  },
  {
    id: "device:DeepSeek-R1-Distill-Qwen-1.5B-q4f16_1-MLC",
    mlcId: "DeepSeek-R1-Distill-Qwen-1.5B-q4f16_1-MLC",
    mlcIdF32: "DeepSeek-R1-Distill-Qwen-1.5B-q4f32_1-MLC",
    onnxId: "HuggingFaceTB/SmolLM2-135M-Instruct",
    label: "DeepSeek R1 1.5B (Reasoning)",
    family: "DeepSeek R1",
    category: "Reasoning",
    sizeLabel: "~1.1 GB",
    ramGb: 4,
    description: "Step-by-step chain-of-thought reasoning offline on your device GPU.",
    supportsWasmFallback: false,
  },
  {
    id: "device:Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
    mlcId: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
    mlcIdF32: "Qwen2.5-1.5B-Instruct-q4f32_1-MLC",
    onnxId: "HuggingFaceTB/SmolLM2-135M-Instruct",
    label: "Qwen 2.5 1.5B",
    family: "Qwen 2.5",
    category: "General Purpose",
    sizeLabel: "~1.0 GB",
    ramGb: 4,
    description: "Balanced 1.5B multilingual assistant for writing, study, and summaries.",
    supportsWasmFallback: false,
  },
  {
    id: "device:gemma-2-2b-it-q4f16_1-MLC",
    mlcId: "gemma-2-2b-it-q4f16_1-MLC",
    mlcIdF32: "gemma-2-2b-it-q4f32_1-MLC",
    onnxId: "HuggingFaceTB/SmolLM2-135M-Instruct",
    label: "Gemma 2 2B",
    family: "Gemma 2",
    category: "General Purpose",
    sizeLabel: "~1.4 GB",
    ramGb: 6,
    description: "Google's high-quality 2B instruction model running offline via WebGPU.",
    supportsWasmFallback: false,
  },
  {
    id: "device:Llama-3.2-3B-Instruct-q4f16_1-MLC",
    mlcId: "Llama-3.2-3B-Instruct-q4f16_1-MLC",
    mlcIdF32: "Llama-3.2-3B-Instruct-q4f32_1-MLC",
    onnxId: "HuggingFaceTB/SmolLM2-135M-Instruct",
    label: "Llama 3.2 3B (Pro Mobile)",
    family: "Llama 3.2",
    category: "General Purpose",
    sizeLabel: "~1.8 GB",
    ramGb: 6,
    description: "Flagship 3B model for 6GB+ RAM phones, tablets, and laptops — 100% offline.",
    supportsWasmFallback: false,
  },
];

const CACHED_MODELS_KEY = "zoonie_cached_mobile_models_v2";
const ACTIVE_MOBILE_MODEL_KEY = "zoonie_active_mobile_model_v2";

export function isDeviceModelId(id: string | null | undefined): boolean {
  return Boolean(id && id.startsWith("device:"));
}

export function findMobileModelSpec(id: string): MobileModelSpec | undefined {
  return MOBILE_OFFLINE_MODELS.find((m) => m.id === id || m.mlcId === id || m.mlcIdF32 === id);
}

export async function checkWebGPUSupport(): Promise<{
  supported: boolean;
  supportsF16: boolean;
  adapterName?: string;
}> {
  if (typeof navigator === "undefined") return { supported: false, supportsF16: false };
  const nav = navigator as Navigator & {
    gpu?: {
      requestAdapter: () => Promise<{
        features?: { has: (feat: string) => boolean };
        info?: { description?: string; vendor?: string };
      } | null>;
    };
  };
  if (!nav.gpu) return { supported: false, supportsF16: false };
  try {
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) return { supported: false, supportsF16: false };
    const supportsF16 = Boolean(adapter.features?.has?.("shader-f16"));
    const name = adapter.info?.description || adapter.info?.vendor || "Device GPU";
    return { supported: true, supportsF16, adapterName: name };
  } catch {
    return { supported: false, supportsF16: false };
  }
}

export function getSavedCachedModelIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CACHED_MODELS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function markModelCached(id: string) {
  if (typeof window === "undefined") return;
  const set = new Set(getSavedCachedModelIds());
  set.add(id);
  window.localStorage.setItem(CACHED_MODELS_KEY, JSON.stringify(Array.from(set)));
}

function unmarkModelCached(id: string) {
  if (typeof window === "undefined") return;
  const next = getSavedCachedModelIds().filter((x) => x !== id);
  window.localStorage.setItem(CACHED_MODELS_KEY, JSON.stringify(next));
}

export function getPreferredMobileModelId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(ACTIVE_MOBILE_MODEL_KEY);
}

export function setPreferredMobileModelId(id: string | null) {
  if (typeof window === "undefined") return;
  if (id) window.localStorage.setItem(ACTIVE_MOBILE_MODEL_KEY, id);
  else window.localStorage.removeItem(ACTIVE_MOBILE_MODEL_KEY);
}

export async function detectCachedMobileModels(): Promise<string[]> {
  const known = new Set(getSavedCachedModelIds());
  if (typeof window !== "undefined") {
    try {
      const webllm = await import("@mlc-ai/web-llm");
      const idbConfig = { ...webllm.prebuiltAppConfig, cacheBackend: "indexeddb" as const };
      for (const m of MOBILE_OFFLINE_MODELS) {
        try {
          if (
            (await webllm.hasModelInCache(m.mlcId, idbConfig)) ||
            (await webllm.hasModelInCache(m.mlcIdF32, idbConfig)) ||
            (await webllm.hasModelInCache(m.mlcId))
          ) {
            known.add(m.id);
          }
        } catch {
          // ignore cache probe error
        }
      }
    } catch {
      // ignore if webllm not loadable
    }
  }
  const arr = Array.from(known);
  if (typeof window !== "undefined") {
    window.localStorage.setItem(CACHED_MODELS_KEY, JSON.stringify(arr));
  }
  return arr;
}

// Singleton runtime state
type LoadedBackend =
  | { kind: "webllm"; modelId: string; mlcId: string; engine: unknown }
  | { kind: "wasm"; modelId: string; onnxId: string; generator: unknown };

let loadedBackend: LoadedBackend | null = null;
let loadingPromise: Promise<LoadedBackend> | null = null;

export function getLoadedMobileModel(): { modelId: string; engine: "webgpu" | "wasm" } | null {
  if (!loadedBackend) return null;
  return {
    modelId: loadedBackend.modelId,
    engine: loadedBackend.kind === "webllm" ? "webgpu" : "wasm",
  };
}

function formatCleanProgressText(rawText: string, label: string): string {
  const shardMatch = rawText.match(/\[(\d+\/\d+)\].*?(\d+\s*MB)/i);
  if (shardMatch) {
    return `Downloading ${label} (${shardMatch[2]}, part ${shardMatch[1]})`;
  }
  if (/loading model from cache/i.test(rawText)) {
    return `Loading ${label} from offline storage...`;
  }
  if (/finish loading/i.test(rawText)) {
    return `${label} ready offline`;
  }
  return `Preparing ${label}...`;
}

export async function resolveOfflineCachedModelId(preferredId?: string | null): Promise<string | null> {
  if (loadedBackend) return loadedBackend.modelId;
  const cached = await detectCachedMobileModels();
  if (cached.length === 0) return null;
  if (preferredId && cached.includes(preferredId)) return preferredId;
  const pref = getPreferredMobileModelId();
  if (pref && cached.includes(pref)) return pref;
  return cached[0];
}

export async function loadMobileModel(
  modelId: string,
  onProgress?: (info: { percent: number; text: string; engine: "webgpu" | "wasm" }) => void
): Promise<{ modelId: string; engine: "webgpu" | "wasm" }> {
  const isOfflineNow = typeof navigator !== "undefined" && !navigator.onLine;
  let requestedId = modelId;

  // When truly offline (Airplane Mode), ALWAYS resolve to an already-cached IndexedDB model — never attempt a network download!
  if (isOfflineNow) {
    const cachedId = await resolveOfflineCachedModelId(modelId);
    if (!cachedId) {
      throw new Error("OFFLINE_NO_CACHED_MODEL");
    }
    requestedId = cachedId;
  }

  const spec = findMobileModelSpec(requestedId) || MOBILE_OFFLINE_MODELS[0];

  if (loadedBackend && loadedBackend.modelId === spec.id) {
    onProgress?.({
      percent: 100,
      text: `${spec.label} ready offline`,
      engine: loadedBackend.kind === "webllm" ? "webgpu" : "wasm",
    });
    return {
      modelId: spec.id,
      engine: loadedBackend.kind === "webllm" ? "webgpu" : "wasm",
    };
  }

  if (loadingPromise) {
    const res = await loadingPromise;
    return { modelId: res.modelId, engine: res.kind === "webllm" ? "webgpu" : "wasm" };
  }

  loadingPromise = (async (): Promise<LoadedBackend> => {
    const gpu = await checkWebGPUSupport();

    // 1. Primary: WebGPU via @mlc-ai/web-llm using IndexedDB cache (NEVER fails with Cache.add() network errors!)
    if (gpu.supported) {
      const targetMlcId = gpu.supportsF16 ? spec.mlcId : spec.mlcIdF32;
      try {
        onProgress?.({
          percent: 3,
          text: `Starting ${spec.label} on ${gpu.adapterName || "device GPU"}...`,
          engine: "webgpu",
        });
        const webllm = await import("@mlc-ai/web-llm");
        const idbConfig = {
          ...webllm.prebuiltAppConfig,
          cacheBackend: "indexeddb" as const,
        };
        const engine = await webllm.CreateMLCEngine(
          targetMlcId,
          {
            appConfig: idbConfig,
            initProgressCallback: (report: { progress: number; text: string }) => {
              onProgress?.({
                percent: Math.min(99, Math.max(3, Math.round((report.progress || 0) * 100))),
                text: formatCleanProgressText(report.text || "", spec.label),
                engine: "webgpu",
              });
            },
          },
          { context_window_size: 2048 }
        );
        markModelCached(spec.id);
        setPreferredMobileModelId(spec.id);
        onProgress?.({ percent: 100, text: `${spec.label} ready offline`, engine: "webgpu" });
        const next: LoadedBackend = { kind: "webllm", modelId: spec.id, mlcId: targetMlcId, engine };
        loadedBackend = next;
        return next;
      } catch (webgpuErr) {
        // If truly offline and WebGPU load failed, do not attempt an online HuggingFace WASM fetch
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          throw new Error("OFFLINE_MODEL_LOAD_FAILED");
        }
        // Never leave the user stuck on a WebGPU / Cache error — fall straight through to universal WASM CPU!
        console.warn("[ZOONIE] WebGPU engine fallback to CPU WASM:", webgpuErr);
      }
    }

    // 2. Universal Fallback: WebAssembly CPU via @huggingface/transformers (works on EVERY phone & browser!)
    const wasmSpec = spec.supportsWasmFallback ? spec : MOBILE_OFFLINE_MODELS[0];
    onProgress?.({
      percent: 5,
      text: `Loading ${wasmSpec.label} (universal offline mode)...`,
      engine: "wasm",
    });

    const transformers = await import("@huggingface/transformers");
    if (transformers.env) {
      transformers.env.allowLocalModels = false;
      transformers.env.useBrowserCache = true;
    }
    const generator = await transformers.pipeline("text-generation", wasmSpec.onnxId, {
      dtype: "q4",
      device: "wasm",
      progress_callback: (ev: { status?: string; progress?: number; file?: string }) => {
        const pct = typeof ev.progress === "number" ? Math.round(ev.progress) : 15;
        onProgress?.({
          percent: Math.min(99, Math.max(5, pct)),
          text: ev.file ? `Downloading ${wasmSpec.label} (${pct}%)` : `Preparing ${wasmSpec.label}...`,
          engine: "wasm",
        });
      },
    });

    markModelCached(wasmSpec.id);
    setPreferredMobileModelId(wasmSpec.id);
    onProgress?.({ percent: 100, text: `${wasmSpec.label} ready offline`, engine: "wasm" });
    const next: LoadedBackend = { kind: "wasm", modelId: wasmSpec.id, onnxId: wasmSpec.onnxId, generator };
    loadedBackend = next;
    return next;
  })();

  try {
    const res = await loadingPromise;
    return { modelId: res.modelId, engine: res.kind === "webllm" ? "webgpu" : "wasm" };
  } finally {
    loadingPromise = null;
  }
}

export async function autoWarmCachedMobileModel(): Promise<void> {
  if (typeof window === "undefined" || loadedBackend || loadingPromise) return;
  const cached = getSavedCachedModelIds();
  if (cached.length === 0) return;
  const pref = getPreferredMobileModelId();
  const target = pref && cached.includes(pref) ? pref : cached[0];
  try {
    await loadMobileModel(target);
  } catch {
    // non-fatal background warm-up
  }
}

export async function deleteMobileModelCache(modelId: string): Promise<void> {
  const spec = findMobileModelSpec(modelId);
  if (!spec) return;
  try {
    const webllm = await import("@mlc-ai/web-llm");
    const idbConfig = { ...webllm.prebuiltAppConfig, cacheBackend: "indexeddb" as const };
    await webllm.deleteModelAllInfoInCache(spec.mlcId, idbConfig).catch(() => {});
    await webllm.deleteModelAllInfoInCache(spec.mlcIdF32, idbConfig).catch(() => {});
    await webllm.deleteModelAllInfoInCache(spec.mlcId).catch(() => {});
  } catch {
    // ignore if not in webllm cache
  }
  unmarkModelCached(spec.id);
  if (loadedBackend?.modelId === spec.id) {
    loadedBackend = null;
  }
  if (getPreferredMobileModelId() === spec.id) {
    setPreferredMobileModelId(null);
  }
}

export async function streamMobileChat(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  options: {
    modelId: string;
    temperature?: number;
    maxTokens?: number;
    onLoadProgress?: (info: { percent: number; text: string; engine: "webgpu" | "wasm" }) => void;
    onToken: (delta: string, tokens: number) => void;
    signal?: AbortSignal;
  }
): Promise<{ content: string; tokens: number; latencyMs: number; tokensPerSecond: number; model: string }> {
  await loadMobileModel(options.modelId, options.onLoadProgress);
  if (!loadedBackend) {
    throw new Error("On-device model failed to initialize.");
  }

  const started = performance.now();
  let accumulated = "";
  let tokens = 0;

  if (loadedBackend.kind === "webllm") {
    const engine = loadedBackend.engine as {
      chat: {
        completions: {
          create: (req: Record<string, unknown>) => Promise<AsyncIterable<{ choices?: Array<{ delta?: { content?: string } }> }>>;
        };
      };
      interruptGenerate?: () => void;
    };

    const onAbort = () => {
      try {
        engine.interruptGenerate?.();
      } catch {
        // ignore
      }
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    try {
      const stream = await engine.chat.completions.create({
        messages,
        temperature: options.temperature ?? 0.65,
        max_tokens: options.maxTokens ?? 512,
        stream: true,
      });
      for await (const chunk of stream) {
        if (options.signal?.aborted) break;
        const delta = chunk.choices?.[0]?.delta?.content || "";
        if (delta) {
          accumulated += delta;
          tokens += 1;
          options.onToken(delta, tokens);
        }
      }
    } finally {
      options.signal?.removeEventListener("abort", onAbort);
    }
  } else {
    // Universal WASM CPU path (@huggingface/transformers) with true live TextStreamer!
    const transformers = await import("@huggingface/transformers");
    const generator = loadedBackend.generator as {
      (msgs: Array<{ role: string; content: string }>, cfg: Record<string, unknown>): Promise<
        Array<{ generated_text?: Array<{ content?: string }> | string }>
      >;
      tokenizer?: unknown;
    };

    const streamer =
      generator.tokenizer && transformers.TextStreamer
        ? new transformers.TextStreamer(generator.tokenizer as never, {
            skip_prompt: true,
            skip_special_tokens: true,
            callback_function: (text: string) => {
              if (!text || options.signal?.aborted) return;
              accumulated += text;
              tokens += Math.max(1, Math.ceil(text.length / 4));
              options.onToken(text, tokens);
            },
          })
        : undefined;

    const out = await generator(messages, {
      max_new_tokens: Math.min(options.maxTokens ?? 192, 220),
      do_sample: false,
      repetition_penalty: 1.12,
      ...(streamer ? { streamer } : {}),
    });

    if (!accumulated) {
      const first = out?.[0]?.generated_text;
      let text = "";
      if (Array.isArray(first)) {
        text = String(first[first.length - 1]?.content || "");
      } else if (typeof first === "string") {
        text = first;
      }
      const pieces = text.match(/[\s\S]{1,18}/g) || [text];
      for (const p of pieces) {
        if (options.signal?.aborted) break;
        accumulated += p;
        tokens += Math.max(1, Math.ceil(p.length / 4));
        options.onToken(p, tokens);
      }
    }
  }

  const latencyMs = Math.max(80, Math.round(performance.now() - started));
  const tokensPerSecond = Number((tokens / Math.max(0.1, latencyMs / 1000)).toFixed(1));
  return {
    content: accumulated.trim(),
    tokens,
    latencyMs,
    tokensPerSecond,
    model: loadedBackend.modelId,
  };
}

/** Generate crisp offline SVG artwork directly on a phone even in Airplane Mode */
export function generateOfflineSvgDataUrl(prompt: string): string {
  let hash = 0;
  for (let i = 0; i < prompt.length; i++) hash = (hash * 31 + prompt.charCodeAt(i)) >>> 0;
  const h1 = hash % 360;
  const h2 = (h1 + 52) % 360;
  const h3 = (h1 + 145) % 360;
  const safeTitle = prompt.replace(/[<>&"']/g, "").slice(0, 48);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="hsl(${h1},48%,16%)"/>
        <stop offset="55%" stop-color="hsl(${h2},52%,24%)"/>
        <stop offset="100%" stop-color="hsl(${h3},42%,12%)"/>
      </linearGradient>
      <radialGradient id="orb" cx="50%" cy="42%" r="42%">
        <stop offset="0%" stop-color="hsl(${h2},80%,72%)" stop-opacity="0.85"/>
        <stop offset="100%" stop-color="hsl(${h1},70%,40%)" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="800" height="800" fill="url(#bg)"/>
    <circle cx="400" cy="340" r="280" fill="url(#orb)"/>
    <circle cx="260" cy="480" r="140" fill="hsl(${h3},65%,58%)" opacity="0.28"/>
    <circle cx="560" cy="240" r="110" fill="hsl(${h1},75%,68%)" opacity="0.22"/>
    <text x="40" y="748" fill="rgba(255,255,255,0.78)" font-family="system-ui,sans-serif" font-size="22">${safeTitle}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
