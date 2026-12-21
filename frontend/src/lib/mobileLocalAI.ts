"use client";

/**
 * ZOONIE On-Device Mobile & Offline Browser AI Engine.
 *
 * Runs real open-source LLMs 100% locally, offline, and free directly on phones
 * (Android, iOS) and desktop browsers with ZERO server calls after first download:
 *   1) Primary: WebGPU GPU acceleration via @mlc-ai/web-llm (15-45 tok/s on mobile GPUs)
 *   2) Universal Fallback: WebAssembly (WASM CPU) via @huggingface/transformers
 *      for older phones/browsers without WebGPU support.
 *
 * Weights are cached permanently in the browser's Cache Storage / IndexedDB so
 * models continue working in Airplane Mode.
 */

export interface MobileModelSpec {
  id: string; // e.g. "device:SmolLM2-360M-Instruct-q4f16_1-MLC"
  mlcId: string;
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
    id: "device:SmolLM2-135M-Instruct-q0f16-MLC",
    mlcId: "SmolLM2-135M-Instruct-q0f16-MLC",
    onnxId: "HuggingFaceTB/SmolLM2-135M-Instruct",
    label: "SmolLM2 135M (Instant Phone)",
    family: "SmolLM2",
    category: "Fast Mobile",
    sizeLabel: "~95 MB",
    ramGb: 1,
    description: "Fastest offline phone model (~95 MB) — downloads in seconds and answers fast on ANY phone (WebGPU + CPU WASM).",
    supportsWasmFallback: true,
  },
  {
    id: "device:SmolLM2-360M-Instruct-q4f16_1-MLC",
    mlcId: "SmolLM2-360M-Instruct-q4f16_1-MLC",
    onnxId: "HuggingFaceTB/SmolLM2-360M-Instruct",
    label: "SmolLM2 360M (Phone Balanced)",
    family: "SmolLM2",
    category: "Fast Mobile",
    sizeLabel: "~260 MB",
    ramGb: 2,
    description: "Balanced lightweight model that runs offline on any phone (WebGPU + CPU WASM).",
    supportsWasmFallback: true,
  },
  {
    id: "device:Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
    mlcId: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
    onnxId: "onnx-community/Qwen2.5-0.5B-Instruct",
    label: "Qwen 2.5 0.5B (Compact)",
    family: "Qwen 2.5",
    category: "Fast Mobile",
    sizeLabel: "~380 MB",
    ramGb: 2,
    description: "Snappy multilingual phone assistant for everyday chat and voice (WebGPU + CPU WASM).",
    supportsWasmFallback: true,
  },
  {
    id: "device:Llama-3.2-1B-Instruct-q4f16_1-MLC",
    mlcId: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    onnxId: "onnx-community/Llama-3.2-1B-Instruct-q4f16",
    label: "Llama 3.2 1B (Mobile)",
    family: "Llama 3.2",
    category: "General Purpose",
    sizeLabel: "~700 MB",
    ramGb: 3,
    description: "Meta's mobile-tuned 1B model — crisp, natural answers completely offline on your phone.",
    supportsWasmFallback: false,
  },
  {
    id: "device:Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC",
    mlcId: "Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC",
    onnxId: "onnx-community/Qwen2.5-Coder-1.5B-Instruct",
    label: "Qwen 2.5 Coder 1.5B",
    family: "Qwen Coder",
    category: "Coding",
    sizeLabel: "~1.0 GB",
    ramGb: 4,
    description: "Offline mobile coding specialist for Python, JS, HTML, and debugging on the go.",
    supportsWasmFallback: false,
  },
  {
    id: "device:DeepSeek-R1-Distill-Qwen-1.5B-q4f16_1-MLC",
    mlcId: "DeepSeek-R1-Distill-Qwen-1.5B-q4f16_1-MLC",
    onnxId: "onnx-community/DeepSeek-R1-Distill-Qwen-1.5B-ONNX",
    label: "DeepSeek R1 1.5B (Reasoning)",
    family: "DeepSeek R1",
    category: "Reasoning",
    sizeLabel: "~1.1 GB",
    ramGb: 4,
    description: "Step-by-step chain-of-thought reasoning offline on your phone GPU.",
    supportsWasmFallback: false,
  },
  {
    id: "device:Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
    mlcId: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
    onnxId: "onnx-community/Qwen2.5-1.5B-Instruct",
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
    onnxId: "onnx-community/gemma-2-2b-it",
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
    onnxId: "onnx-community/Llama-3.2-3B-Instruct",
    label: "Llama 3.2 3B (Pro Mobile)",
    family: "Llama 3.2",
    category: "General Purpose",
    sizeLabel: "~1.8 GB",
    ramGb: 6,
    description: "Flagship 3B model for 6GB+ RAM phones, tablets, and laptops — 100% offline.",
    supportsWasmFallback: false,
  },
];

const CACHED_MODELS_KEY = "zoonie_cached_mobile_models_v1";
const ACTIVE_MOBILE_MODEL_KEY = "zoonie_active_mobile_model_v1";

export function isDeviceModelId(id: string | null | undefined): boolean {
  return Boolean(id && id.startsWith("device:"));
}

export function findMobileModelSpec(id: string): MobileModelSpec | undefined {
  return MOBILE_OFFLINE_MODELS.find((m) => m.id === id || m.mlcId === id);
}

export async function checkWebGPUSupport(): Promise<{ supported: boolean; adapterName?: string }> {
  if (typeof navigator === "undefined") return { supported: false };
  const nav = navigator as Navigator & {
    gpu?: { requestAdapter: () => Promise<{ name?: string; info?: { description?: string; vendor?: string } } | null> };
  };
  if (!nav.gpu) return { supported: false };
  try {
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) return { supported: false };
    const name = adapter.info?.description || adapter.info?.vendor || "Device GPU";
    return { supported: true, adapterName: name };
  } catch {
    return { supported: false };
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
      for (const m of MOBILE_OFFLINE_MODELS) {
        try {
          if (await webllm.hasModelInCache(m.mlcId)) {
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

export async function loadMobileModel(
  modelId: string,
  onProgress?: (info: { percent: number; text: string; engine: "webgpu" | "wasm" }) => void
): Promise<{ modelId: string; engine: "webgpu" | "wasm" }> {
  const spec = findMobileModelSpec(modelId) || MOBILE_OFFLINE_MODELS[0];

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

    // 1. Primary: WebGPU via @mlc-ai/web-llm (blazing GPU speed on modern Android, iOS, Desktop)
    if (gpu.supported) {
      onProgress?.({
        percent: 2,
        text: `Initializing ${spec.label} on ${gpu.adapterName || "device GPU"}...`,
        engine: "webgpu",
      });
      const webllm = await import("@mlc-ai/web-llm");
      const engine = await webllm.CreateMLCEngine(
        spec.mlcId,
        {
          initProgressCallback: (report: { progress: number; text: string }) => {
            onProgress?.({
              percent: Math.min(100, Math.round((report.progress || 0) * 100)),
              text: report.text || `Loading ${spec.label}...`,
              engine: "webgpu",
            });
          },
        },
        // Compact 2048 context window on mobile/browser doubles prompt speed and halves RAM/VRAM use
        { context_window_size: 2048 }
      );
      markModelCached(spec.id);
      setPreferredMobileModelId(spec.id);
      const next: LoadedBackend = { kind: "webllm", modelId: spec.id, mlcId: spec.mlcId, engine };
      loadedBackend = next;
      return next;
    }

    // 2. Universal Fallback: WebAssembly CPU via @huggingface/transformers (works on EVERY phone/browser!)
    const wasmSpec = spec.supportsWasmFallback ? spec : MOBILE_OFFLINE_MODELS[0];
    onProgress?.({
      percent: 5,
      text: `WebGPU unavailable — loading ${wasmSpec.label} via universal CPU WebAssembly...`,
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
          text: ev.file ? `Caching ${ev.file} (${pct}%)` : ev.status || "Loading offline weights...",
          engine: "wasm",
        });
      },
    });

    markModelCached(wasmSpec.id);
    setPreferredMobileModelId(wasmSpec.id);
    onProgress?.({ percent: 100, text: `${wasmSpec.label} ready offline (WASM CPU)`, engine: "wasm" });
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
    await webllm.deleteModelAllInfoInCache(spec.mlcId);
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
        max_tokens: options.maxTokens ?? 768,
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
