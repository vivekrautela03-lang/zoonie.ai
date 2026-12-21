"use client";

import { getPreferredMobileModelId, getSavedCachedModelIds } from "@/lib/mobileLocalAI";

export type AutoAgentKind = "chat" | "code" | "reasoner" | "web" | "writer" | "image" | "video";

export interface RoutedAgentPlan {
  kind: AutoAgentKind;
  label: string;
  temperature: number;
  maxTokens: number;
  needsWebSearch: boolean;
  wantsImages: boolean;
  systemPrompt: string;
  recommendedMobileModelId: string;
}

const IMAGE_RE =
  /^(?:\/image\b|(?:(?:can\s+you|could\s+you|please)\s+)*(?:(?:draw|paint|sketch|illustrate)\s+(?:me\s+)?\S|(?:generate|create|make|design|render)\s+(?:me\s+)?(?:an?\s+)?(?:image|picture|photo|illustration|artwork|logo|poster|drawing|icon|wallpaper)\b))/i;
const REAL_PHOTO_RE =
  /\b(?:show\s+(?:me\s+)?(?:some\s+|a\s+)?(?:pictures?|photos?|images?|pics?)\s+of|(?:pictures?|photos?|images?|pics?)\s+of|what\s+does\s+.+\s+look\s+like|with\s+(?:pictures?|photos?|images?))\b/i;
const VIDEO_RE =
  /^(?:\/video\b|(?:please\s+)?(?:generate|create|make|render|animate)\s+(?:me\s+)?(?:an?\s+)?(?:video|clip|reel|animation|trailer|movie|storyboard)\b)/i;
const CODE_RE =
  /(?:^\/code\b|\b(write|create|build|fix|debug|refactor|implement|code|make|give me)\b.{0,45}\b(python|javascript|typescript|html|css|react|nextjs|next\.js|node|sql|java|c\+\+|rust|go|bash|powershell|script|function|component|api|website|app|program|algorithm|loop|regex)\b|```)/i;
const REASON_RE =
  /\b(prove|derive|step[\s-]by[\s-]step|analyze|analyse|compare|pros and cons|trade-?offs?|architecture|solve|equation|probability|logic puzzle|why does|explain deeply|calculate)\b/i;
const WEB_RE =
  /\b(latest|today|yesterday|tonight|this week|this year|currently|current|recent|news|weather|forecast|temperature|price|stock|bitcoin|crypto|score|match|winner|who won|who is|what is|where is|when was|explain|define|tell me about|about |release date|2025|2026|2027|ceo of|president|prime minister|population|search|look up|google)\b/i;
const WRITE_RE =
  /\b(write an? (?:email|letter|essay|story|poem|speech|blog|caption|post|cover letter|resume)|rewrite|paraphrase|summarize|summarise|translate|polish|make this sound)\b/i;

const FAST_DEFAULT_MOBILE_ID = "device:SmolLM2-360M-Instruct-q4f16_1-MLC";
const FAST_CODER_MOBILE_ID = "device:Qwen2.5-Coder-0.5B-Instruct-q4f16_1-MLC";
const FAST_SMART_MOBILE_ID = "device:Qwen2.5-0.5B-Instruct-q4f16_1-MLC";

export function routeTaskAutomatically(
  prompt: string,
  explicitMode: "auto" | "code" | "image" | "video" = "auto",
  opts: { webEnabled: boolean; isOnline: boolean }
): RoutedAgentPlan {
  const clean = prompt.trim();
  const cached = new Set(getSavedCachedModelIds());
  const preferred = getPreferredMobileModelId();

  // Always prefer an already-cached specialist model first; if nothing is cached yet, pick the fast lightweight default (~198 MB)!
  const pickBestMobile = (cachedPriorityOrder: string[], firstDownloadDefault: string): string => {
    for (const id of cachedPriorityOrder) {
      if (cached.has(id)) return id;
    }
    if (preferred && cached.has(preferred)) return preferred;
    return firstDownloadDefault;
  };

  if (explicitMode === "image" || IMAGE_RE.test(clean)) {
    return {
      kind: "image",
      label: "Image Creator Agent",
      temperature: 0.6,
      maxTokens: 256,
      needsWebSearch: false,
      wantsImages: false,
      systemPrompt: "You are ZOONIE Image Creator.",
      recommendedMobileModelId: pickBestMobile([FAST_DEFAULT_MOBILE_ID], FAST_DEFAULT_MOBILE_ID),
    };
  }

  if (explicitMode === "video" || VIDEO_RE.test(clean)) {
    return {
      kind: "video",
      label: "Video Director Agent",
      temperature: 0.6,
      maxTokens: 256,
      needsWebSearch: false,
      wantsImages: false,
      systemPrompt: "You are ZOONIE Video Director.",
      recommendedMobileModelId: pickBestMobile([FAST_DEFAULT_MOBILE_ID], FAST_DEFAULT_MOBILE_ID),
    };
  }

  if (explicitMode === "code" || CODE_RE.test(clean)) {
    return {
      kind: "code",
      label: "Coding Agent",
      temperature: 0.2,
      maxTokens: 512,
      needsWebSearch: false,
      wantsImages: false,
      systemPrompt:
        "You are ZOONIE Coding Agent. Write clean, complete, directly runnable code inside fenced Markdown code blocks with the language tag. Keep explanations concise and practical.",
      recommendedMobileModelId: pickBestMobile(
        [
          "device:Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC",
          FAST_CODER_MOBILE_ID,
          FAST_SMART_MOBILE_ID,
          "device:Llama-3.2-1B-Instruct-q4f16_1-MLC",
          FAST_DEFAULT_MOBILE_ID,
        ],
        FAST_CODER_MOBILE_ID
      ),
    };
  }

  if (REASON_RE.test(clean)) {
    return {
      kind: "reasoner",
      label: "Reasoning Agent",
      temperature: 0.3,
      maxTokens: 480,
      needsWebSearch: opts.webEnabled && opts.isOnline && WEB_RE.test(clean),
      wantsImages: opts.webEnabled && opts.isOnline && REAL_PHOTO_RE.test(clean),
      systemPrompt:
        "You are ZOONIE Reasoning Agent. Break the problem down clearly step by step, verify logic and math, and give a crisp final answer.",
      recommendedMobileModelId: pickBestMobile(
        [
          "device:DeepSeek-R1-Distill-Qwen-1.5B-q4f16_1-MLC",
          "device:Llama-3.2-1B-Instruct-q4f16_1-MLC",
          FAST_SMART_MOBILE_ID,
          FAST_DEFAULT_MOBILE_ID,
        ],
        FAST_DEFAULT_MOBILE_ID
      ),
    };
  }

  if (WRITE_RE.test(clean)) {
    return {
      kind: "writer",
      label: "Writing Agent",
      temperature: 0.72,
      maxTokens: 480,
      needsWebSearch: false,
      wantsImages: false,
      systemPrompt:
        "You are ZOONIE Writing Agent. Write clear, natural, human-sounding prose tailored to the user's tone. Skip robotic openings.",
      recommendedMobileModelId: pickBestMobile(
        [
          "device:Llama-3.2-1B-Instruct-q4f16_1-MLC",
          FAST_SMART_MOBILE_ID,
          FAST_DEFAULT_MOBILE_ID,
        ],
        FAST_DEFAULT_MOBILE_ID
      ),
    };
  }

  if (opts.webEnabled && opts.isOnline && (REAL_PHOTO_RE.test(clean) || WEB_RE.test(clean))) {
    return {
      kind: "web",
      label: REAL_PHOTO_RE.test(clean) ? "Visual Search Agent" : "Web Research Agent",
      temperature: 0.45,
      maxTokens: 440,
      needsWebSearch: true,
      wantsImages: true,
      systemPrompt:
        "You are ZOONIE Web Research Agent. Use the provided live internet search results to give a concise, accurate, up-to-date answer in clean Markdown. Visual photos are already displayed alongside your reply.",
      recommendedMobileModelId: pickBestMobile(
        [
          "device:Llama-3.2-1B-Instruct-q4f16_1-MLC",
          FAST_SMART_MOBILE_ID,
          FAST_DEFAULT_MOBILE_ID,
        ],
        FAST_DEFAULT_MOBILE_ID
      ),
    };
  }

  return {
    kind: "chat",
    label: "Fast Assistant",
    temperature: 0.6,
    maxTokens: 384,
    needsWebSearch: false,
    wantsImages: false,
    systemPrompt:
      "You are ZOONIE, a fast, warm, clear personal assistant. Give direct, helpful answers in clean Markdown without filler.",
    recommendedMobileModelId: pickBestMobile(
      [
        FAST_DEFAULT_MOBILE_ID,
        FAST_SMART_MOBILE_ID,
        "device:Llama-3.2-1B-Instruct-q4f16_1-MLC",
      ],
      FAST_DEFAULT_MOBILE_ID
    ),
  };
}

// Track anonymous Pollinations cooldown so consecutive messages skip straight to fast fallback in 0ms!
let pollinationsCooldownUntil = 0;

function recordPollinationsCooldown(status: number, errorBody: string) {
  if (status === 402 || status === 429 || /free limit|rate_limited|retry after/i.test(errorBody)) {
    const m = errorBody.match(/retry after\s+(\d+)\s*s/i);
    const secs = m ? Math.min(60, Math.max(10, Number(m[1]))) : 45;
    pollinationsCooldownUntil = Date.now() + secs * 1000;
  }
}

async function emitSmoothChunks(
  fullText: string,
  onToken: (delta: string, tokens: number) => void,
  signal?: AbortSignal
): Promise<number> {
  const parts = fullText.match(/[\s\S]{1,24}/g) || [fullText];
  let tokens = 0;
  for (const p of parts) {
    if (signal?.aborted) break;
    tokens += Math.max(1, Math.ceil(p.length / 4));
    onToken(p, tokens);
    await new Promise((r) => setTimeout(r, 12));
  }
  return tokens;
}

/**
 * Direct Browser -> Online Free AI Completion!
 * Uses non-streaming POST (`stream: false`, 0.35s–1.5s) because Pollinations' SSE stream
 * intermittently fails with HTTP 400. Smoothly streams words into the UI on arrival, and
 * tracks cooldowns so back-to-back messages never stall waiting on rate-limited endpoints.
 */
export async function tryDirectBrowserOnlineLLM(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  options: {
    temperature?: number;
    maxTokens?: number;
    onToken: (delta: string, tokens: number) => void;
    signal?: AbortSignal;
  }
): Promise<{ content: string; tokens: number; latencyMs: number; tokensPerSecond: number; model: string } | null> {
  if (Date.now() < pollinationsCooldownUntil) {
    return null;
  }

  const started = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  const onParentAbort = () => ctrl.abort();
  options.signal?.addEventListener("abort", onParentAbort, { once: true });

  try {
    const res = await fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai-fast",
        messages,
        temperature: options.temperature ?? 0.6,
        max_tokens: options.maxTokens ?? 700,
        stream: false,
      }),
      signal: ctrl.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      recordPollinationsCooldown(res.status, errText);
      return null;
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = String(data?.choices?.[0]?.message?.content || "").trim();
    if (!text || /free limit reached|rate_limited/i.test(text)) {
      recordPollinationsCooldown(402, text);
      return null;
    }

    const tokens = await emitSmoothChunks(text, options.onToken, options.signal);
    const latencyMs = Math.max(120, Math.round(performance.now() - started));
    const tokensPerSecond = Number((tokens / Math.max(0.1, latencyMs / 1000)).toFixed(1));
    return { content: text, tokens, latencyMs, tokensPerSecond, model: "zoonie-online:fast" };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onParentAbort);
  }
}

export function isPollinationsOnCooldown(): boolean {
  return Date.now() < pollinationsCooldownUntil;
}
