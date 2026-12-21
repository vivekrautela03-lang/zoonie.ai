"use client";

import { UNIFIED_OFFLINE_MODEL } from "@/lib/mobileLocalAI";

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

const UNIFIED_MOBILE_ID = UNIFIED_OFFLINE_MODEL.id;

export function routeTaskAutomatically(
  prompt: string,
  explicitMode: "auto" | "code" | "image" | "video" = "auto",
  opts: { webEnabled: boolean; isOnline: boolean }
): RoutedAgentPlan {
  const clean = prompt.trim();

  if (explicitMode === "image" || IMAGE_RE.test(clean)) {
    return {
      kind: "image",
      label: "Image Creator",
      temperature: 0.5,
      maxTokens: 256,
      needsWebSearch: false,
      wantsImages: false,
      systemPrompt: "You are ZOONIE Image Creator.",
      recommendedMobileModelId: UNIFIED_MOBILE_ID,
    };
  }

  if (explicitMode === "video" || VIDEO_RE.test(clean)) {
    return {
      kind: "video",
      label: "Video Director",
      temperature: 0.5,
      maxTokens: 256,
      needsWebSearch: false,
      wantsImages: false,
      systemPrompt: "You are ZOONIE Video Director.",
      recommendedMobileModelId: UNIFIED_MOBILE_ID,
    };
  }

  if (explicitMode === "code" || CODE_RE.test(clean)) {
    return {
      kind: "code",
      label: "Coding Agent",
      temperature: 0.25,
      maxTokens: 440,
      needsWebSearch: false,
      wantsImages: false,
      systemPrompt:
        "You are ZOONIE. Write clean, complete, directly runnable code inside a fenced Markdown code block with the language tag, followed by a brief clear explanation.",
      recommendedMobileModelId: UNIFIED_MOBILE_ID,
    };
  }

  if (REASON_RE.test(clean)) {
    return {
      kind: "reasoner",
      label: "Reasoning Agent",
      temperature: 0.35,
      maxTokens: 400,
      needsWebSearch: opts.webEnabled && opts.isOnline && WEB_RE.test(clean),
      wantsImages: opts.webEnabled && opts.isOnline && REAL_PHOTO_RE.test(clean),
      systemPrompt:
        "You are ZOONIE. Solve the problem step by step clearly and give a direct final answer.",
      recommendedMobileModelId: UNIFIED_MOBILE_ID,
    };
  }

  if (WRITE_RE.test(clean)) {
    return {
      kind: "writer",
      label: "Writing Agent",
      temperature: 0.65,
      maxTokens: 400,
      needsWebSearch: false,
      wantsImages: false,
      systemPrompt:
        "You are ZOONIE. Write clear, natural, human-sounding prose directly without robotic filler.",
      recommendedMobileModelId: UNIFIED_MOBILE_ID,
    };
  }

  if (opts.webEnabled && opts.isOnline && (REAL_PHOTO_RE.test(clean) || WEB_RE.test(clean))) {
    return {
      kind: "web",
      label: REAL_PHOTO_RE.test(clean) ? "Visual Search Agent" : "Web Research Agent",
      temperature: 0.4,
      maxTokens: 380,
      needsWebSearch: true,
      wantsImages: true,
      systemPrompt:
        "You are ZOONIE. Use the provided live web results to give a clear, accurate, concise answer in clean Markdown.",
      recommendedMobileModelId: UNIFIED_MOBILE_ID,
    };
  }

  return {
    kind: "chat",
    label: "ZOONIE Assistant",
    temperature: 0.45,
    maxTokens: 360,
    needsWebSearch: false,
    wantsImages: false,
    systemPrompt:
      "You are ZOONIE, a clear, accurate, concise personal AI assistant. Answer the user's question directly in clean Markdown and strictly follow any requested length limits.",
    recommendedMobileModelId: UNIFIED_MOBILE_ID,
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
