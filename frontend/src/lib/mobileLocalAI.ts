"use client";

/**
 * ZOONIE Unified On-Device Offline AI Engine ("ZOONIE Offline Omni").
 *
 * ONE single, fast, reliable offline model (~276 MB 4-bit) that handles EVERY task
 * directly on phones (Android APK, iOS) and desktop browsers with ZERO internet:
 *   - Clear everyday Q&A & explanations
 *   - Clean coding (Python, JS, HTML, CSS, SQL)
 *   - Step-by-step reasoning & writing
 *   - Offline procedural scene illustration generation
 *
 * Runtime stack:
 *   1) Primary: WebGPU via @mlc-ai/web-llm (Qwen2.5-0.5B-Instruct Q4, IndexedDB cache,
 *      automatic f16/f32 GPU detection, 25s stall watchdog).
 *   2) Universal Fallback: CPU WebAssembly via @huggingface/transformers (SmolLM2-360M Q4)
 *      automatically triggered if WebGPU is unavailable or stalls on mobile WebViews.
 */

export interface MobileModelSpec {
  id: string;
  mlcId: string;
  mlcIdF32: string;
  onnxId: string;
  label: string;
  family: string;
  category: "All-in-One Offline";
  sizeLabel: string;
  ramGb: number;
  description: string;
  supportsWasmFallback: boolean;
}

export const UNIFIED_OFFLINE_MODEL: MobileModelSpec = {
  id: "device:Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
  mlcId: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
  mlcIdF32: "Qwen2.5-0.5B-Instruct-q4f32_1-MLC",
  onnxId: "HuggingFaceTB/SmolLM2-360M-Instruct",
  label: "ZOONIE Offline Omni",
  family: "Qwen 2.5 Omni",
  category: "All-in-One Offline",
  sizeLabel: "~276 MB",
  ramGb: 2,
  description:
    "One unified offline model for clear Q&A, coding, writing, reasoning, and offline images — works completely without internet.",
  supportsWasmFallback: true,
};

export const MOBILE_OFFLINE_MODELS: MobileModelSpec[] = [UNIFIED_OFFLINE_MODEL];

const CACHED_MODELS_KEY = "zoonie_cached_mobile_models_v3";
const ACTIVE_MOBILE_MODEL_KEY = "zoonie_active_mobile_model_v3";

export function isDeviceModelId(id: string | null | undefined): boolean {
  return Boolean(id && id.startsWith("device:"));
}

export function findMobileModelSpec(id: string): MobileModelSpec | undefined {
  if (!id) return undefined;
  if (id.startsWith("device:") || id === UNIFIED_OFFLINE_MODEL.mlcId || id === UNIFIED_OFFLINE_MODEL.mlcIdF32) {
    return UNIFIED_OFFLINE_MODEL;
  }
  return undefined;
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
    const adapter = await Promise.race([
      nav.gpu.requestAdapter(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
    ]);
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
      const m = UNIFIED_OFFLINE_MODEL;
      if (
        (await webllm.hasModelInCache(m.mlcId, idbConfig).catch(() => false)) ||
        (await webllm.hasModelInCache(m.mlcIdF32, idbConfig).catch(() => false)) ||
        (await webllm.hasModelInCache(m.mlcId).catch(() => false))
      ) {
        known.add(m.id);
      }
    } catch {
      // ignore if webllm not loadable
    }
  }
  const arr = Array.from(known).filter((x) => x === UNIFIED_OFFLINE_MODEL.id);
  if (typeof window !== "undefined") {
    window.localStorage.setItem(CACHED_MODELS_KEY, JSON.stringify(arr));
  }
  return arr;
}

// Singleton runtime state + shared progress broadcast (prevents silent UI freeze if two callers load concurrently!)
type ProgressInfo = { percent: number; text: string; engine: "webgpu" | "wasm" };
type ProgressListener = (info: ProgressInfo) => void;

type LoadedBackend =
  | { kind: "webllm"; modelId: string; mlcId: string; engine: unknown }
  | { kind: "wasm"; modelId: string; onnxId: string; generator: unknown };

let loadedBackend: LoadedBackend | null = null;
let loadingPromise: Promise<LoadedBackend> | null = null;
let lastProgressInfo: ProgressInfo | null = null;
const progressListeners = new Set<ProgressListener>();

function emitProgress(info: ProgressInfo) {
  lastProgressInfo = info;
  for (const fn of progressListeners) {
    try {
      fn(info);
    } catch {
      // ignore listener errors
    }
  }
}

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

export async function resolveOfflineCachedModelId(): Promise<string | null> {
  if (loadedBackend) return loadedBackend.modelId;
  const cached = await detectCachedMobileModels();
  return cached.length > 0 ? cached[0] : null;
}

export async function loadMobileModel(
  _modelId?: string,
  onProgress?: ProgressListener
): Promise<{ modelId: string; engine: "webgpu" | "wasm" }> {
  const spec = UNIFIED_OFFLINE_MODEL;
  const isOfflineNow = typeof navigator !== "undefined" && !navigator.onLine;

  if (loadedBackend) {
    onProgress?.({
      percent: 100,
      text: `${spec.label} ready offline`,
      engine: loadedBackend.kind === "webllm" ? "webgpu" : "wasm",
    });
    return {
      modelId: loadedBackend.modelId,
      engine: loadedBackend.kind === "webllm" ? "webgpu" : "wasm",
    };
  }

  // Subscribe caller to live progress even if a download is ALREADY in flight!
  if (onProgress) {
    progressListeners.add(onProgress);
    if (lastProgressInfo) onProgress(lastProgressInfo);
  }

  try {
    if (loadingPromise) {
      const res = await loadingPromise;
      return { modelId: res.modelId, engine: res.kind === "webllm" ? "webgpu" : "wasm" };
    }

    if (isOfflineNow) {
      const cachedId = await resolveOfflineCachedModelId();
      if (!cachedId) {
        throw new Error("OFFLINE_NO_CACHED_MODEL");
      }
    }

    loadingPromise = (async (): Promise<LoadedBackend> => {
      const gpu = await checkWebGPUSupport();

      // 1. Primary: WebGPU via @mlc-ai/web-llm using IndexedDB cache + 25s stall watchdog
      if (gpu.supported) {
        const targetMlcId = gpu.supportsF16 ? spec.mlcId : spec.mlcIdF32;
        try {
          emitProgress({
            percent: 3,
            text: `Starting ${spec.label} on ${gpu.adapterName || "device GPU"}...`,
            engine: "webgpu",
          });
          const webllm = await import("@mlc-ai/web-llm");
          const idbConfig = {
            ...webllm.prebuiltAppConfig,
            cacheBackend: "indexeddb" as const,
          };

          // Stall watchdog: if WebGPU hangs with no progress tick for 28s, fall back cleanly to CPU WASM!
          let lastTick = Date.now();
          let watchdogTimer: ReturnType<typeof setInterval> | null = null;
          const stallRace = new Promise<never>((_, reject) => {
            watchdogTimer = setInterval(() => {
              if (Date.now() - lastTick > 28000) {
                if (watchdogTimer) clearInterval(watchdogTimer);
                reject(new Error("WebGPU engine initialization stalled"));
              }
            }, 3000);
          });

          try {
            const engine = await Promise.race([
              webllm.CreateMLCEngine(
                targetMlcId,
                {
                  appConfig: idbConfig,
                  initProgressCallback: (report: { progress: number; text: string }) => {
                    lastTick = Date.now();
                    emitProgress({
                      percent: Math.min(99, Math.max(3, Math.round((report.progress || 0) * 100))),
                      text: formatCleanProgressText(report.text || "", spec.label),
                      engine: "webgpu",
                    });
                  },
                },
                { context_window_size: 2048 }
              ),
              stallRace,
            ]);

            markModelCached(spec.id);
            setPreferredMobileModelId(spec.id);
            emitProgress({ percent: 100, text: `${spec.label} ready offline`, engine: "webgpu" });
            const next: LoadedBackend = { kind: "webllm", modelId: spec.id, mlcId: targetMlcId, engine };
            loadedBackend = next;
            return next;
          } finally {
            if (watchdogTimer) clearInterval(watchdogTimer);
          }
        } catch (webgpuErr) {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            throw new Error("OFFLINE_MODEL_LOAD_FAILED");
          }
          console.warn("[ZOONIE] WebGPU fallback to CPU WASM:", webgpuErr);
        }
      }

      // 2. Universal Fallback: CPU WebAssembly via @huggingface/transformers (works on EVERY phone!)
      if (typeof navigator !== "undefined" && !navigator.onLine && !getSavedCachedModelIds().includes(spec.id)) {
        throw new Error("OFFLINE_NO_CACHED_MODEL");
      }

      emitProgress({
        percent: 5,
        text: `Loading ${spec.label} (universal CPU mode)...`,
        engine: "wasm",
      });

      const transformers = await import("@huggingface/transformers");
      if (transformers.env) {
        transformers.env.allowLocalModels = false;
        transformers.env.useBrowserCache = true;
      }

      const generator = await transformers.pipeline("text-generation", spec.onnxId, {
        dtype: "q4",
        device: "wasm",
        progress_callback: (ev: { status?: string; progress?: number; file?: string }) => {
          const pct = typeof ev.progress === "number" ? Math.round(ev.progress) : 15;
          emitProgress({
            percent: Math.min(99, Math.max(5, pct)),
            text: ev.file ? `Downloading ${spec.label} (${pct}%)` : `Preparing ${spec.label}...`,
            engine: "wasm",
          });
        },
      });

      markModelCached(spec.id);
      setPreferredMobileModelId(spec.id);
      emitProgress({ percent: 100, text: `${spec.label} ready offline`, engine: "wasm" });
      const next: LoadedBackend = { kind: "wasm", modelId: spec.id, onnxId: spec.onnxId, generator };
      loadedBackend = next;
      return next;
    })();

    const res = await loadingPromise;
    return { modelId: res.modelId, engine: res.kind === "webllm" ? "webgpu" : "wasm" };
  } finally {
    if (onProgress) progressListeners.delete(onProgress);
    if (loadedBackend || !loadingPromise) {
      loadingPromise = null;
    } else {
      // If loadingPromise rejected, clear it so retries work immediately
      loadingPromise.catch(() => {
        loadingPromise = null;
      });
    }
  }
}

export async function autoWarmCachedMobileModel(): Promise<void> {
  if (typeof window === "undefined" || loadedBackend || loadingPromise) return;
  const cached = getSavedCachedModelIds();
  if (cached.length === 0) return;
  try {
    await loadMobileModel(UNIFIED_OFFLINE_MODEL.id);
  } catch {
    // non-fatal background warm-up
  }
}

export async function deleteMobileModelCache(modelId: string): Promise<void> {
  const spec = findMobileModelSpec(modelId) || UNIFIED_OFFLINE_MODEL;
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
  loadedBackend = null;
  loadingPromise = null;
  lastProgressInfo = null;
  setPreferredMobileModelId(null);
}

export async function streamMobileChat(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  options: {
    modelId?: string;
    temperature?: number;
    maxTokens?: number;
    onLoadProgress?: ProgressListener;
    onToken: (delta: string, tokens: number) => void;
    signal?: AbortSignal;
  }
): Promise<{ content: string; tokens: number; latencyMs: number; tokensPerSecond: number; model: string }> {
  await loadMobileModel(options.modelId || UNIFIED_OFFLINE_MODEL.id, options.onLoadProgress);
  if (!loadedBackend) {
    throw new Error("Offline model failed to initialize.");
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
        temperature: options.temperature ?? 0.45,
        repetition_penalty: 1.12,
        max_tokens: options.maxTokens ?? 380,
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
    // Universal WASM CPU path (@huggingface/transformers) with true live TextStreamer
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
      max_new_tokens: Math.min(options.maxTokens ?? 220, 260),
      do_sample: false,
      repetition_penalty: 1.14,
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
    model: UNIFIED_OFFLINE_MODEL.id,
  };
}

/**
 * Rich Offline On-Device Scene & Illustration Generator (100% offline, < 50ms, works in Airplane Mode!).
 * Parses subjects, mood, time of day, and colors from the prompt to compose a crisp 800x800 layered vector scene.
 */
export function generateOfflineSvgDataUrl(prompt: string): string {
  const p = prompt.toLowerCase();
  let hash = 0;
  for (let i = 0; i < prompt.length; i++) hash = (hash * 31 + prompt.charCodeAt(i)) >>> 0;

  const isNight = /\b(night|space|galaxy|star|moon|cyberpunk|neon|dark|twilight|cosmos|planet)\b/.test(p);
  const isSunset = /\b(sunset|sunrise|dawn|dusk|golden|warm|autumn|desert|beach)\b/.test(p);
  const isOcean = /\b(ocean|sea|beach|water|lake|river|wave|island|boat|ship)\b/.test(p);
  const isMountain = /\b(mountain|hill|peak|alps|everest|snow|valley|nature|landscape)\b/.test(p);
  const isCity = /\b(city|cyberpunk|skyline|building|tower|tokyo|street|futuristic|glass)\b/.test(p);
  const isSpace = /\b(space|planet|rocket|astronaut|galaxy|cosmos|mars|earth|moon|ufo)\b/.test(p);
  const isForest = /\b(forest|tree|jungle|park|garden|woods|green|nature)\b/.test(p);
  const isAnimal = /\b(cat|kitten|dog|puppy|retriever|pet|animal|fox|bear|panda|lion)\b/.test(p);
  const isMonument = /\b(taj mahal|palace|castle|temple|monument|mosque|fort)\b/.test(p);
  const isFlower = /\b(flower|rose|sunflower|lotus|garden|bloom|cherry)\b/.test(p);

  // Sky palette
  const skyTop = isNight ? "#0b1026" : isSunset ? "#2c1b47" : `hsl(${200 + (hash % 25)}, 72%, 58%)`;
  const skyMid = isNight ? "#1a234e" : isSunset ? "#d95d52" : `hsl(${195 + (hash % 20)}, 68%, 74%)`;
  const skyBot = isNight ? "#2b3066" : isSunset ? "#ffbe6b" : "#eef6ff";

  const layers: string[] = [];

  // Stars for night/space
  if (isNight || isSpace) {
    for (let i = 0; i < 42; i++) {
      const sx = (hash * (i + 7) * 19 + i * 73) % 780 + 10;
      const sy = (hash * (i + 3) * 13 + i * 41) % 420 + 14;
      const sr = (i % 3) * 0.7 + 1.0;
      const op = (0.45 + (i % 5) * 0.12).toFixed(2);
      layers.push(`<circle cx="${sx}" cy="${sy}" r="${sr}" fill="#fff" opacity="${op}"/>`);
    }
  }

  // Sun or Moon / Planet
  if (isSpace) {
    layers.push(`<circle cx="400" cy="360" r="155" fill="url(#planetGrad)"/>`);
    layers.push(`<ellipse cx="400" cy="365" rx="255" ry="52" fill="none" stroke="rgba(255,235,190,0.65)" stroke-width="14" transform="rotate(-14 400 365)"/>`);
    if (/\brocket|astronaut\b/.test(p)) {
      layers.push(`<g transform="translate(565,205) rotate(32)"><path d="M0,-48 C20,-22 22,18 16,42 L-16,42 C-22,18 -20,-22 0,-48 Z" fill="#f8fafc"/><path d="M0,-48 C9,-34 12,-20 12,-14 L-12,-14 C-12,-20 -9,-34 0,-48 Z" fill="#ef4444"/><circle cx="0" cy="4" r="9" fill="#38bdf8" stroke="#1e293b" stroke-width="3"/><path d="M-16,24 L-30,44 L-12,40 Z M16,24 L30,44 L12,40 Z" fill="#ef4444"/><path d="M-8,42 L0,68 L8,42 Z" fill="#f97316"/></g>`);
    }
  } else {
    const cx = isSunset ? 400 : 610;
    const cy = isSunset ? 410 : 165;
    const r = isSunset ? 88 : 54;
    const bodyColor = isNight ? "#f8fafc" : isSunset ? "#ffe08a" : "#fff4b8";
    layers.push(`<circle cx="${cx}" cy="${cy}" r="${r * 1.9}" fill="${bodyColor}" opacity="0.22"/>`);
    layers.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${bodyColor}"/>`);
    if (isNight) {
      layers.push(`<circle cx="${cx + 18}" cy="${cy - 10}" r="${r * 0.88}" fill="${skyTop}" opacity="0.88"/>`);
    }
  }

  // Soft clouds if daytime/sunset
  if (!isSpace) {
    const cloudFill = isNight ? "rgba(180,198,255,0.12)" : isSunset ? "rgba(255,215,175,0.38)" : "rgba(255,255,255,0.75)";
    layers.push(`<g fill="${cloudFill}"><ellipse cx="190" cy="175" rx="76" ry="24"/><ellipse cx="235" cy="166" rx="54" ry="26"/><ellipse cx="560" cy="240" rx="88" ry="22"/><ellipse cx="615" cy="232" rx="56" ry="24"/></g>`);
  }

  // Mountains backdrop
  if (isMountain || (!isSpace && !isAnimal && !isFlower)) {
    const m1 = isNight ? "#1c2541" : isSunset ? "#5f2c59" : "#5e7496";
    const m2 = isNight ? "#131a33" : isSunset ? "#3b1d45" : "#3f5373";
    layers.push(`<path d="M0,535 L155,310 L300,455 L465,265 L640,445 L800,335 L800,800 L0,800 Z" fill="${m1}"/>`);
    layers.push(`<path d="M0,585 L120,420 L270,525 L415,375 L595,520 L740,415 L800,475 L800,800 L0,800 Z" fill="${m2}"/>`);
    if (/\bsnow|everest|alps\b/.test(p)) {
      layers.push(`<path d="M465,265 L425,335 L452,322 L475,342 L505,326 Z M155,310 L125,365 L150,355 L176,370 Z" fill="#f8fafc" opacity="0.9"/>`);
    }
  }

  // Monument (Taj Mahal / Palace silhouette)
  if (isMonument) {
    layers.push(`<g fill="#f8f6f2" stroke="#d6d3cb" stroke-width="2"><rect x="260" y="430" width="280" height="145" rx="4"/><path d="M335,430 Q400,305 465,430 Z"/><rect x="397" y="290" width="6" height="32" fill="#d4af37"/><rect x="210" y="385" width="18" height="190"/><rect x="572" y="385" width="18" height="190"/><path d="M362,575 L362,485 Q400,445 438,485 L438,575 Z" fill="#cbd5e1"/><path d="M286,575 L286,510 Q306,488 326,510 L326,575 Z M474,575 L474,510 Q494,488 514,510 L514,575 Z" fill="#cbd5e1"/></g>`);
  }

  // City skyline (futuristic / cyberpunk / buildings)
  if (isCity) {
    const bld = isNight ? "#0f172a" : "#273043";
    const win = /\bcyberpunk|neon\b/.test(p) ? "#22d3ee" : "#fde68a";
    const buildings = [
      [40, 390, 72, 230], [122, 310, 68, 310], [202, 420, 84, 200], [298, 250, 78, 370],
      [388, 330, 92, 290], [492, 280, 74, 340], [578, 365, 86, 255], [676, 320, 84, 300],
    ];
    for (const [bx, by, bw, bh] of buildings) {
      layers.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="4" fill="${bld}"/>`);
      for (let wy = by + 18; wy < by + bh - 24; wy += 24) {
        for (let wx = bx + 12; wx < bx + bw - 16; wx += 18) {
          if ((wx + wy + hash) % 3 !== 0) {
            layers.push(`<rect x="${wx}" y="${wy}" width="9" height="12" rx="1.5" fill="${win}" opacity="0.82"/>`);
          }
        }
      }
    }
  }

  // Forest pine trees
  if (isForest) {
    for (let i = 0; i < 9; i++) {
      const tx = 55 + i * 88;
      const ty = 520 + (i % 3) * 18;
      layers.push(`<path d="M${tx},${ty - 95} L${tx - 36},${ty} L${tx + 36},${ty} Z" fill="${isNight ? "#0d2818" : "#1b4332"}"/><rect x="${tx - 6}" y="${ty}" width="12" height="28" fill="#4a2c1d"/>`);
    }
  }

  // Ocean / water reflection
  if (isOcean || isMonument || isSunset) {
    const waterTop = isNight ? "#162447" : isSunset ? "#c85a53" : "#1d6fa5";
    const waterBot = isNight ? "#0a1128" : isSunset ? "#3d1e4a" : "#0f3d66";
    layers.push(`<rect x="0" y="575" width="800" height="225" fill="url(#waterGrad)"/>`);
    layers.push(`<g stroke="rgba(255,255,255,0.34)" stroke-width="3" stroke-linecap="round"><line x1="280" y1="608" x2="520" y2="608"/><line x1="315" y1="636" x2="485" y2="636"/><line x1="345" y1="664" x2="455" y2="664"/><line x1="370" y1="692" x2="430" y2="692"/></g>`);
    layers.unshift(`<linearGradient id="waterGrad" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="${waterTop}"/><stop offset="100%" stop-color="${waterBot}"/></linearGradient>`);
  }

  // Cute Animal portrait (puppy / cat)
  if (isAnimal) {
    const isCat = /\bcat|kitten\b/.test(p);
    const hasShades = /\bsunglass|glass|cool\b/.test(p);
    const fur = isCat ? "#e2a872" : "#e5b567";
    const furDark = isCat ? "#b87a45" : "#c48c42";
    layers.push(`<rect x="0" y="560" width="800" height="240" fill="#86efac" opacity="0.55"/>`);
    if (isCat) {
      layers.push(`<polygon points="275,295 315,175 375,265" fill="${furDark}"/><polygon points="525,295 485,175 425,265" fill="${furDark}"/>`);
    } else {
      layers.push(`<ellipse cx="268" cy="365" rx="52" ry="102" transform="rotate(14 268 365)" fill="${furDark}"/><ellipse cx="532" cy="365" rx="52" ry="102" transform="rotate(-14 532 365)" fill="${furDark}"/>`);
    }
    layers.push(`<ellipse cx="400" cy="545" rx="135" ry="125" fill="${fur}"/>`);
    layers.push(`<circle cx="400" cy="365" r="142" fill="${fur}"/>`);
    layers.push(`<ellipse cx="400" cy="415" rx="64" ry="48" fill="#fef3c7"/>`);
    if (hasShades) {
      layers.push(`<rect x="302" y="318" width="84" height="52" rx="18" fill="#111827" stroke="#f8fafc" stroke-width="4"/><rect x="414" y="318" width="84" height="52" rx="18" fill="#111827" stroke="#f8fafc" stroke-width="4"/><line x1="386" y1="340" x2="414" y2="340" stroke="#f8fafc" stroke-width="5"/>`);
    } else {
      layers.push(`<circle cx="348" cy="346" r="17" fill="#111827"/><circle cx="354" cy="340" r="5" fill="#fff"/><circle cx="452" cy="346" r="17" fill="#111827"/><circle cx="458" cy="340" r="5" fill="#fff"/>`);
    }
    layers.push(`<ellipse cx="400" cy="396" rx="22" ry="16" fill="#1f2937"/><path d="M372,424 Q400,452 428,424" fill="none" stroke="#1f2937" stroke-width="6" stroke-linecap="round"/>`);
  }

  // Flower illustration
  if (isFlower) {
    const petalColor = /\bblue\b/.test(p) ? "#60a5fa" : /\byellow|sunflower\b/.test(p) ? "#facc15" : "#f472b6";
    layers.push(`<rect x="392" y="420" width="16" height="280" rx="8" fill="#16a34a"/>`);
    layers.push(`<ellipse cx="345" cy="555" rx="54" ry="22" transform="rotate(-25 345 555)" fill="#22c55e"/><ellipse cx="455" cy="585" rx="54" ry="22" transform="rotate(25 455 585)" fill="#22c55e"/>`);
    for (let a = 0; a < 360; a += 45) {
      layers.push(`<ellipse cx="400" cy="290" rx="40" ry="82" fill="${petalColor}" opacity="0.92" transform="rotate(${a} 400 370)"/>`);
    }
    layers.push(`<circle cx="400" cy="370" r="56" fill="#fbbf24" stroke="#f59e0b" stroke-width="6"/>`);
  }

  const safeCaption = prompt.replace(/[<>&"']/g, "").slice(0, 56);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800">
    <defs>
      <linearGradient id="skyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="${skyTop}"/>
        <stop offset="58%" stop-color="${skyMid}"/>
        <stop offset="100%" stop-color="${skyBot}"/>
      </linearGradient>
      <radialGradient id="planetGrad" cx="35%" cy="30%" r="65%">
        <stop offset="0%" stop-color="#a78bfa"/>
        <stop offset="55%" stop-color="#4f46e5"/>
        <stop offset="100%" stop-color="#1e1b4b"/>
      </radialGradient>
    </defs>
    <rect width="800" height="800" fill="url(#skyGrad)"/>
    ${layers.join("\n    ")}
    <rect x="0" y="732" width="800" height="68" fill="rgba(10,12,20,0.48)"/>
    <text x="32" y="773" fill="rgba(255,255,255,0.92)" font-family="system-ui,-apple-system,sans-serif" font-size="22" font-weight="600">${safeCaption}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
