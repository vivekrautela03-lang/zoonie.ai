"use client";

import { getPreferredMobileModelId, getSavedCachedModelIds } from "@/lib/mobileLocalAI";

export type AutoAgentKind = "chat" | "code" | "reasoner" | "web" | "writer" | "image" | "video";

export interface RoutedAgentPlan {
  kind: AutoAgentKind;
  label: string;
  temperature: number;
  maxTokens: number;
  needsWebSearch: boolean;
  systemPrompt: string;
  recommendedMobileModelId: string;
}

const IMAGE_RE =
  /^(?:\/image\b|(?:please\s+)?(?:generate|create|draw|make|design|paint|render)\s+(?:me\s+)?(?:an?\s+)?(?:image|picture|photo|illustration|artwork|logo|poster|drawing|icon)\b)/i;
const VIDEO_RE =
  /^(?:\/video\b|(?:please\s+)?(?:generate|create|make|render|animate)\s+(?:me\s+)?(?:an?\s+)?(?:video|clip|reel|animation|trailer|movie|storyboard)\b)/i;
const CODE_RE =
  /(?:^\/code\b|\b(write|create|build|fix|debug|refactor|implement|code)\b.{0,45}\b(python|javascript|typescript|html|css|react|nextjs|next\.js|node|sql|java|c\+\+|rust|go|bash|powershell|script|function|component|api|website|app|program|algorithm|loop|regex)\b|```)/i;
const REASON_RE =
  /\b(prove|derive|step[\s-]by[\s-]step|analyze|analyse|compare|pros and cons|trade-?offs?|architecture|solve|equation|probability|logic puzzle|why does|explain deeply|calculate)\b/i;
const WEB_RE =
  /\b(latest|today|yesterday|tonight|this week|this year|currently|current|recent|news|weather|forecast|temperature|price|stock|bitcoin|crypto|score|match|winner|who won|who is|what is|where is|when was|release date|2025|2026|2027|ceo of|president|prime minister|population|search|look up|google)\b/i;
const WRITE_RE =
  /\b(write an? (?:email|letter|essay|story|poem|speech|blog|caption|post|cover letter|resume)|rewrite|paraphrase|summarize|summarise|translate|polish|make this sound)\b/i;

export function routeTaskAutomatically(
  prompt: string,
  explicitMode: "auto" | "code" | "image" | "video" = "auto",
  opts: { webEnabled: boolean; isOnline: boolean }
): RoutedAgentPlan {
  const clean = prompt.trim();
  const cached = new Set(getSavedCachedModelIds());
  const preferred = getPreferredMobileModelId();

  const pickBestMobile = (preferredOrder: string[]): string => {
    for (const id of preferredOrder) {
      if (cached.has(id)) return id;
    }
    if (preferred && cached.has(preferred)) return preferred;
    // Default to ultra-fast 95 MB SmolLM2-135M so first-time phone users start answering in seconds!
    return preferredOrder[preferredOrder.length - 1] || "device:SmolLM2-135M-Instruct-q0f16-MLC";
  };

  if (explicitMode === "image" || IMAGE_RE.test(clean)) {
    return {
      kind: "image",
      label: "Image Creator Agent",
      temperature: 0.6,
      maxTokens: 256,
      needsWebSearch: false,
      systemPrompt: "You are ZOONIE Image Creator.",
      recommendedMobileModelId: pickBestMobile(["device:SmolLM2-135M-Instruct-q0f16-MLC"]),
    };
  }

  if (explicitMode === "video" || VIDEO_RE.test(clean)) {
    return {
      kind: "video",
      label: "Video Director Agent",
      temperature: 0.6,
      maxTokens: 256,
      needsWebSearch: false,
      systemPrompt: "You are ZOONIE Video Director.",
      recommendedMobileModelId: pickBestMobile(["device:SmolLM2-135M-Instruct-q0f16-MLC"]),
    };
  }

  if (explicitMode === "code" || CODE_RE.test(clean)) {
    return {
      kind: "code",
      label: "Coding Agent",
      temperature: 0.2,
      maxTokens: 640,
      needsWebSearch: false,
      systemPrompt:
        "You are ZOONIE Coding Agent. Write clean, complete, directly runnable code inside fenced Markdown code blocks with the language tag. Keep explanations short and practical.",
      recommendedMobileModelId: pickBestMobile([
        "device:Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC",
        "device:Llama-3.2-1B-Instruct-q4f16_1-MLC",
        "device:Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
        "device:SmolLM2-360M-Instruct-q4f16_1-MLC",
        "device:SmolLM2-135M-Instruct-q0f16-MLC",
      ]),
    };
  }

  if (REASON_RE.test(clean)) {
    return {
      kind: "reasoner",
      label: "Reasoning Agent",
      temperature: 0.3,
      maxTokens: 520,
      needsWebSearch: opts.webEnabled && opts.isOnline && WEB_RE.test(clean),
      systemPrompt:
        "You are ZOONIE Reasoning Agent. Break the problem down clearly step by step, verify logic and math, and give a crisp final answer.",
      recommendedMobileModelId: pickBestMobile([
        "device:DeepSeek-R1-Distill-Qwen-1.5B-q4f16_1-MLC",
        "device:Llama-3.2-1B-Instruct-q4f16_1-MLC",
        "device:Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
        "device:SmolLM2-360M-Instruct-q4f16_1-MLC",
        "device:SmolLM2-135M-Instruct-q0f16-MLC",
      ]),
    };
  }

  if (WRITE_RE.test(clean)) {
    return {
      kind: "writer",
      label: "Writing Agent",
      temperature: 0.72,
      maxTokens: 480,
      needsWebSearch: false,
      systemPrompt:
        "You are ZOONIE Writing Agent. Write clear, natural, human-sounding prose tailored to the user's tone. Skip robotic openings.",
      recommendedMobileModelId: pickBestMobile([
        "device:Llama-3.2-1B-Instruct-q4f16_1-MLC",
        "device:SmolLM2-360M-Instruct-q4f16_1-MLC",
        "device:Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
        "device:SmolLM2-135M-Instruct-q0f16-MLC",
      ]),
    };
  }

  if (opts.webEnabled && opts.isOnline && WEB_RE.test(clean)) {
    return {
      kind: "web",
      label: "Web Research Agent",
      temperature: 0.45,
      maxTokens: 480,
      needsWebSearch: true,
      systemPrompt:
        "You are ZOONIE Web Research Agent. Use the provided live internet search results to give a concise, accurate, up-to-date answer and cite sources naturally.",
      recommendedMobileModelId: pickBestMobile([
        "device:Llama-3.2-1B-Instruct-q4f16_1-MLC",
        "device:Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
        "device:SmolLM2-360M-Instruct-q4f16_1-MLC",
        "device:SmolLM2-135M-Instruct-q0f16-MLC",
      ]),
    };
  }

  return {
    kind: "chat",
    label: "Fast Assistant",
    temperature: 0.6,
    maxTokens: 384,
    needsWebSearch: opts.webEnabled && opts.isOnline && clean.length >= 14,
    systemPrompt:
      "You are ZOONIE, a fast, warm, clear personal assistant. Give direct, helpful answers in clean Markdown without filler.",
    recommendedMobileModelId: pickBestMobile([
      "device:SmolLM2-135M-Instruct-q0f16-MLC",
      "device:SmolLM2-360M-Instruct-q4f16_1-MLC",
      "device:Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
      "device:Llama-3.2-1B-Instruct-q4f16_1-MLC",
    ]),
  };
}

/**
 * Direct Browser -> Online Free AI Streaming!
 * Calling text.pollinations.ai directly from the user's phone/browser uses the user's own IP
 * (avoiding Vercel's shared serverless IP rate limit!) and supports CORS (`*`) out of the box.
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
  const started = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 11000);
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
        stream: true,
      }),
      signal: ctrl.signal,
    });

    if (!res.ok || !res.body) return null;

    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let full = "";
    let tokens = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() || "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payload);
          const delta = parsed?.choices?.[0]?.delta?.content || "";
          if (delta) {
            if (full.length === 0 && delta.includes("Free limit reached")) return null;
            full += delta;
            tokens += Math.max(1, Math.ceil(delta.length / 4));
            options.onToken(delta, tokens);
          }
        } catch {
          // ignore partial JSON
        }
      }
    }

    if (!full.trim() || full.includes("Free limit reached")) return null;
    const latencyMs = Math.max(100, Math.round(performance.now() - started));
    const tokensPerSecond = Number((tokens / Math.max(0.1, latencyMs / 1000)).toFixed(1));
    return { content: full.trim(), tokens, latencyMs, tokensPerSecond, model: "zoonie-online:fast" };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onParentAbort);
  }
}
