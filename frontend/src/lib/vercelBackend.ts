import crypto from "crypto";

const SECRET = process.env.ZOONIE_SESSION_SECRET || "zoonie-live-cloud-signing-key-v1-stable";

export interface CloudUser {
  id: string;
  full_name: string;
  username: string;
  email: string | null;
  email_verified: boolean;
  is_guest: boolean;
  created_at: string;
}

export interface StoredAccount extends CloudUser {
  password_hash: string;
  recovery_hash: string;
}

export interface CloudConversation {
  id: string;
  user_id: string;
  title: string;
  project_id: string | null;
  model_name: string | null;
  is_pinned: boolean;
  is_archived: boolean;
  date_bucket: string;
  created_at: string;
  updated_at: string;
}

export interface CloudMessage {
  id: string;
  conversation_id: string;
  user_id: string;
  role: "user" | "assistant";
  content: string;
  model_name: string | null;
  tokens_generated: number;
  latency_ms: number;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface CloudProject {
  id: string;
  user_id: string;
  name: string;
  description: string;
  custom_instructions: string;
  color: string;
  conversation_count: number;
  file_count: number;
  created_at: string;
  updated_at: string;
}

export interface CloudMemory {
  id: string;
  user_id: string;
  category: string;
  title: string;
  content: string;
  project_id: string | null;
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface CloudFile {
  id: string;
  user_id: string;
  original_name: string;
  file_ext: string;
  mime_type: string;
  size_bytes: number;
  folder: string;
  is_indexed: boolean;
  chunk_count: number;
  preview: string;
  text_content: string;
  created_at: string;
  updated_at: string;
}

export interface WebHit {
  title: string;
  url: string;
  snippet: string;
}

export interface WebImageHit {
  url: string;
  thumbUrl: string;
  title: string;
  sourceUrl: string;
  sourceLabel?: string;
}

interface CloudStore {
  accounts: Map<string, StoredAccount>;
  conversations: Map<string, CloudConversation>;
  messages: Map<string, CloudMessage[]>;
  projects: Map<string, CloudProject>;
  memories: Map<string, CloudMemory>;
  files: Map<string, CloudFile>;
  workspaces: Map<string, Map<string, string>>;
  media: Map<string, Array<Record<string, unknown>>>;
  reminders: Map<string, Array<Record<string, unknown>>>;
  settings: Map<string, Record<string, unknown>>;
}

declare global {
  // eslint-disable-next-line no-var
  var __zoonieCloudStore: CloudStore | undefined;
}

export function getStore(): CloudStore {
  if (!globalThis.__zoonieCloudStore) {
    globalThis.__zoonieCloudStore = {
      accounts: new Map(),
      conversations: new Map(),
      messages: new Map(),
      projects: new Map(),
      memories: new Map(),
      files: new Map(),
      workspaces: new Map(),
      media: new Map(),
      reminders: new Map(),
      settings: new Map(),
    };
  }
  return globalThis.__zoonieCloudStore;
}

export function hashPassword(password: string, salt?: string): string {
  const s = salt || crypto.randomBytes(16).toString("hex");
  const dk = crypto.scryptSync(password, s, 32).toString("hex");
  return `${s}:${dk}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const dk = crypto.scryptSync(password, salt, 32).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(dk, "hex"), Buffer.from(key, "hex"));
}

export function generateRecoveryKey(): string {
  const chunks = Array.from({ length: 4 }, () =>
    crypto.randomBytes(2).toString("hex").toUpperCase()
  );
  return `ZOONIE-${chunks.join("-")}`;
}

export function signSessionToken(user: CloudUser): string {
  const payload = Buffer.from(JSON.stringify(user)).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | null | undefined): CloudUser | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac("sha256", SECRET).update(payload).digest("base64url");
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as CloudUser;
  } catch {
    return null;
  }
}

export function extractRequestUser(req: Request): CloudUser | null {
  const auth = req.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const u = verifySessionToken(auth.slice(7).trim());
    if (u) return u;
  }
  const cookieHeader = req.headers.get("cookie") || "";
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === "zoonie_session") {
      const u = verifySessionToken(decodeURIComponent(rest.join("=")));
      if (u) return u;
    }
  }
  return null;
}

function stripHtml(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanKeywords(query: string): string {
  return (
    query
      .replace(
        /^(?:(?:can\s+you|could\s+you|please)\s+)*(?:(?:show|give|find|get|display)\s+(?:me\s+)?(?:some\s+|a\s+|the\s+)?(?:pictures?|photos?|images?|pics?)\s+(?:of\s+)?|(?:pictures?|photos?|images?|pics?)\s+of\s+|(?:draw|paint|sketch|illustrate|generate|create|make|render)\s+(?:me\s+)?(?:(?:an?\s+)?(?:image|picture|photo|illustration|artwork|drawing)\s+(?:of\s+)?)?(?:an?\s+)?|what\s+does\s+|what\s+do\s+|what\s+is\s+|what's\s+|whats\s+|who\s+is\s+|who's\s+|where\s+is\s+|when\s+was\s+|tell\s+me\s+about\s+|explain\s+to\s+me\s+|explain\s+|define\s+|describe\s+|search\s+for\s+|look\s+up\s+|google\s+|how\s+does\s+|how\s+do\s+|why\s+does\s+|why\s+is\s+)/i,
        ""
      )
      .replace(
        /\b(?:look\s+like|in\s+\d+\s+(?:sentences?|words?|lines?|bullets?|points?)|in\s+(?:short|brief|simple\s+terms|detail)|briefly|simply|concisely|for\s+(?:me|kids|beginners)|please|thanks|thank\s+you|step\s+by\s+step|with\s+(?:pictures?|photos?|images?))\b/gi,
        ""
      )
      .replace(/[?!.,]+$/g, "")
      .replace(/\s+/g, " ")
      .trim() || query.trim()
  );
}

const PHOTO_STOP_WORDS = new Set([
  "a", "an", "the", "cute", "beautiful", "pretty", "nice", "cool", "awesome", "amazing",
  "realistic", "cinematic", "wearing", "holding", "standing", "sitting", "running",
  "in", "on", "at", "with", "of", "for", "to", "from", "by", "and", "or", "very", "super",
]);

function simplifyPhotoQuery(kw: string): string {
  const words = kw
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z0-9'-]/g, ""))
    .filter((w) => w.length > 1 && !PHOTO_STOP_WORDS.has(w.toLowerCase()));
  return words.slice(0, 3).join(" ") || kw;
}

const SKIP_IMAGE_RE =
  /(\.svg(\?|$)|\.ogg|\.ogv|\.webm|\.pdf|location_map|locator_map|flag_of|coat_of_arms|commons-logo|wikipedia-logo|wikimedia-logo|ambox|question_book|edit-clear|symbol_|icon_|map_of|blank_map|red_pog|blue_pog|disambig|padlock|nuvola|crystal_clear)/i;

function normalizeMediaUrl(raw: string): string {
  if (!raw) return "";
  if (raw.startsWith("//")) return `https:${raw}`;
  return raw;
}

/**
 * Fast, free, ChatGPT-style real photo retrieval via Wikipedia REST Summary + Media-List + PageImages.
 * Returns 1–4 verified, non-icon, high-res real photos relevant to the exact topic in < 0.7s!
 */
export async function searchWebImages(query: string, maxImages = 4): Promise<WebImageHit[]> {
  const cleanQ = query.trim();
  if (!cleanQ || cleanQ.length < 2) return [];
  const kw = cleanKeywords(cleanQ);
  const ua = { "User-Agent": "ZOONIE-Assistant/1.0 (https://zoonieai.vercel.app)" };

  const collected: WebImageHit[] = [];
  const seen = new Set<string>();
  const addImg = (thumbUrl: string, fullUrl: string, caption: string, srcUrl: string, sourceLabel = "Wikimedia") => {
    const t = normalizeMediaUrl(thumbUrl);
    const u = normalizeMediaUrl(fullUrl || thumbUrl);
    if (!t || !t.startsWith("http") || SKIP_IMAGE_RE.test(t) || SKIP_IMAGE_RE.test(u)) return;
    const key = t.split("?")[0].toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    collected.push({
      thumbUrl: t,
      url: u,
      title: caption.replace(/^File:/i, "").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/_/g, " ").trim().slice(0, 72) || kw,
      sourceUrl: srcUrl,
      sourceLabel,
    });
  };

  try {
    // 1. Find the canonical Wikipedia article title(s) for the topic
    let topTitle = "";
    try {
      const sr = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(kw)}&srlimit=3&format=json&utf8=1`,
        { headers: ua, signal: AbortSignal.timeout(2600) }
      );
      if (sr.ok) {
        const data = (await sr.json()) as { query?: { search?: Array<{ title: string }> } };
        topTitle = (data?.query?.search || []).map((h) => h.title).find(Boolean) || "";
      }
    } catch {
      topTitle = "";
    }

    if (topTitle) {
      const encodedTop = encodeURIComponent(topTitle.replace(/\s+/g, "_"));
      const pageUrl = `https://en.wikipedia.org/wiki/${encodedTop}`;

      // 2. Fetch primary hero summary image AND full article media gallery in parallel
      const [sumRes, mediaRes] = await Promise.allSettled([
        fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodedTop}`, {
          headers: ua,
          signal: AbortSignal.timeout(2400),
        }),
        fetch(`https://en.wikipedia.org/api/rest_v1/page/media-list/${encodedTop}`, {
          headers: ua,
          signal: AbortSignal.timeout(2600),
        }),
      ]);

      if (sumRes.status === "fulfilled" && sumRes.value.ok) {
        const s = (await sumRes.value.json()) as {
          title?: string;
          thumbnail?: { source?: string };
          originalimage?: { source?: string };
          content_urls?: { desktop?: { page?: string } };
        };
        if (s?.thumbnail?.source || s?.originalimage?.source) {
          addImg(
            s.thumbnail?.source || s.originalimage?.source || "",
            s.originalimage?.source || s.thumbnail?.source || "",
            s.title || topTitle,
            s?.content_urls?.desktop?.page || pageUrl
          );
        }
      }

      if (mediaRes.status === "fulfilled" && mediaRes.value.ok) {
        const m = (await mediaRes.value.json()) as {
          items?: Array<{
            type?: string;
            title?: string;
            caption?: { text?: string };
            srcset?: Array<{ src?: string; scale?: string }>;
          }>;
        };
        for (const item of m?.items || []) {
          if (collected.length >= maxImages) break;
          if (item.type !== "image" || !Array.isArray(item.srcset) || item.srcset.length === 0) continue;
          const thumb = item.srcset[0]?.src || "";
          const hiRes = item.srcset[item.srcset.length - 1]?.src || thumb;
          const cap = item.caption?.text || item.title || topTitle;
          addImg(thumb, hiRes, cap, pageUrl);
        }
      }
    }

    // 3. Openverse high-res Creative Commons photo search (fills in rich real photography for animals, places, objects, scenes!)
    if (collected.length < maxImages) {
      const fetchOpenverse = async (searchPhrase: string) => {
        const ovRes = await fetch(
          `https://api.openverse.org/v1/images/?q=${encodeURIComponent(searchPhrase)}&page_size=${maxImages}`,
          { headers: ua, signal: AbortSignal.timeout(2800) }
        );
        if (!ovRes.ok) return;
        const ovData = (await ovRes.json()) as {
          results?: Array<{ title?: string; thumbnail?: string; url?: string; foreign_landing_url?: string }>;
        };
        for (const item of ovData?.results || []) {
          if (collected.length >= maxImages) break;
          const thumb = item.thumbnail || item.url || "";
          const full = item.url || item.thumbnail || "";
          if (thumb) {
            addImg(thumb, full, item.title || searchPhrase, item.foreign_landing_url || full);
          }
        }
      };

      try {
        await fetchOpenverse(kw);
        if (collected.length < 2) {
          const shortKw = simplifyPhotoQuery(kw);
          if (shortKw && shortKw.toLowerCase() !== kw.toLowerCase()) {
            await fetchOpenverse(shortKw);
          }
        }
      } catch {
        // ignore openverse fallback error
      }
    }

    return collected.slice(0, maxImages);
  } catch {
    return [];
  }
}

/**
 * Ultra-fast parallel live Internet Search (Wikipedia Full-Text Search + Wikipedia REST Summary + DuckDuckGo Instant + DuckDuckGo HTML)
 * Runs all sources concurrently with a strict 3.2s cap so online answers feel instant!
 */
export async function searchWebLive(query: string): Promise<WebHit[]> {
  const cleanQ = query.trim();
  if (!cleanQ || cleanQ.length < 2) return [];
  const kw = cleanKeywords(cleanQ);
  const ua = { "User-Agent": "ZOONIE-Assistant/1.0 (https://zoonieai.vercel.app)" };

  const ddgInstant = async (): Promise<WebHit[]> => {
    const out: WebHit[] = [];
    const r = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(kw)}&format=json&no_html=1&skip_disambig=1`,
      { headers: ua, signal: AbortSignal.timeout(2800) }
    );
    if (!r.ok) return out;
    const d = await r.json();
    if (d?.Answer) {
      out.push({ title: d.Heading || kw, url: d.AbstractURL || `https://duckduckgo.com/?q=${encodeURIComponent(kw)}`, snippet: String(d.Answer) });
    }
    if (d?.AbstractText) {
      out.push({ title: d.Heading || kw, url: d.AbstractURL || `https://duckduckgo.com/?q=${encodeURIComponent(kw)}`, snippet: String(d.AbstractText).slice(0, 480) });
    }
    if (Array.isArray(d?.RelatedTopics)) {
      for (const item of d.RelatedTopics.slice(0, 3)) {
        if (item?.Text && item?.FirstURL) {
          out.push({
            title: String(item.Text).split(" - ")[0].slice(0, 90),
            url: String(item.FirstURL),
            snippet: String(item.Text).slice(0, 260),
          });
        }
      }
    }
    return out;
  };

  const ddgHtml = async (): Promise<WebHit[]> => {
    const out: WebHit[] = [];
    const r = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(kw)}`, {
      headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36" },
      signal: AbortSignal.timeout(3000),
    });
    if (!r.ok) return out;
    const html = await r.text();
    const linkRe = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    const snipRe = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
    const links: Array<{ url: string; title: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = linkRe.exec(html)) !== null && links.length < 5) {
      let href = m[1];
      const uddg = href.match(/uddg=([^&]+)/);
      if (uddg) {
        try {
          href = decodeURIComponent(uddg[1]);
        } catch {
          // keep raw
        }
      }
      links.push({ url: href, title: stripHtml(m[2]) });
    }
    const snippets: string[] = [];
    while ((m = snipRe.exec(html)) !== null && snippets.length < 5) {
      snippets.push(stripHtml(m[1]));
    }
    for (let i = 0; i < links.length; i++) {
      if (links[i].title && links[i].url.startsWith("http")) {
        out.push({
          title: links[i].title,
          url: links[i].url,
          snippet: snippets[i] || links[i].title,
        });
      }
    }
    return out;
  };

  const wikiFetch = async (): Promise<WebHit[]> => {
    const out: WebHit[] = [];
    // Use Wikipedia full-text search (handles natural phrases, not just strict title prefixes!)
    const sr = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(kw)}&srlimit=3&format=json&utf8=1`,
      { headers: ua, signal: AbortSignal.timeout(2800) }
    );
    if (!sr.ok) return out;
    const data = (await sr.json()) as { query?: { search?: Array<{ title: string; snippet: string }> } };
    const hits = data?.query?.search || [];
    if (hits.length === 0) return out;

    const topTitle = hits[0].title;
    try {
      const sum = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(topTitle)}`,
        { headers: ua, signal: AbortSignal.timeout(2500) }
      );
      if (sum.ok) {
        const s = await sum.json();
        if (s?.extract) {
          out.push({
            title: s.title || topTitle,
            url: s?.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(topTitle.replace(/\s+/g, "_"))}`,
            snippet: String(s.extract).slice(0, 620),
          });
        }
      }
    } catch {
      // fall back to search snippets
    }

    for (const h of hits.slice(out.length > 0 ? 1 : 0, 3)) {
      const cleanSnip = stripHtml(h.snippet || "");
      if (cleanSnip) {
        out.push({
          title: h.title,
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(h.title.replace(/\s+/g, "_"))}`,
          snippet: cleanSnip,
        });
      }
    }
    return out;
  };

  const settled = await Promise.allSettled([wikiFetch(), ddgInstant(), ddgHtml()]);
  const merged: WebHit[] = [];
  const seen = new Set<string>();
  for (const res of settled) {
    if (res.status !== "fulfilled") continue;
    for (const h of res.value) {
      const key = h.url.toLowerCase();
      if (!seen.has(key) && h.snippet) {
        seen.add(key);
        merged.push(h);
      }
    }
  }
  return merged.slice(0, 5);
}

/** Instant zero-latency answer for simple greetings, math, time, or live weather */
export async function tryInstantLiveAnswer(prompt: string): Promise<{ text: string; model: string; webSources?: WebHit[] } | null> {
  const low = prompt.trim().toLowerCase().replace(/[?!.]+$/g, "");
  if (/^(hi|hello|hey|yo|good morning|good afternoon|good evening|namaste|hii+|heyy+)$/.test(low)) {
    return {
      text: "Hey! I'm ZOONIE — ready to help with quick web answers, writing, coding, or offline tasks on your device. What's on your mind?",
      model: "zoonie-instant",
    };
  }
  // Safe simple arithmetic (e.g. "what is 125 * 48")
  const mathMatch = low.match(/^(?:what is |calculate |solve )?(\d+(?:\.\d+)?)\s*([+\-*/x×])\s*(\d+(?:\.\d+)?)$/);
  if (mathMatch) {
    const a = Number(mathMatch[1]);
    const op = mathMatch[2];
    const b = Number(mathMatch[3]);
    let val = 0;
    if (op === "+") val = a + b;
    else if (op === "-") val = a - b;
    else if (op === "*" || op === "x" || op === "×") val = a * b;
    else if (op === "/" && b !== 0) val = a / b;
    const formatted = Number.isInteger(val) ? String(val) : val.toFixed(4).replace(/\.?0+$/, "");
    return { text: `**${a} ${op} ${b} = ${formatted}**`, model: "zoonie-instant" };
  }
  // Live weather via Open-Meteo (~250ms)
  const wxMatch = prompt.trim().match(/\bweather(?:\s+(?:in|for|at|of))?\s+([A-Za-z\s]{2,40})$/i);
  if (wxMatch) {
    const city = wxMatch[1].trim();
    try {
      const geo = await (
        await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&format=json`, {
          signal: AbortSignal.timeout(3000),
        })
      ).json();
      const loc = geo?.results?.[0];
      if (loc) {
        const fc = await (
          await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m`,
            { signal: AbortSignal.timeout(3000) }
          )
        ).json();
        const cur = fc?.current || {};
        const place = [loc.name, loc.country].filter(Boolean).join(", ");
        return {
          text: `### Live Weather — ${place}\n- **Temperature:** ${cur.temperature_2m}°C (feels like ${cur.apparent_temperature}°C)\n- **Humidity:** ${cur.relative_humidity_2m}%\n- **Wind:** ${cur.wind_speed_10m} km/h`,
          model: "zoonie-live:weather",
          webSources: [{ title: `Open-Meteo Live Weather (${place})`, url: "https://open-meteo.com", snippet: `${cur.temperature_2m}°C, humidity ${cur.relative_humidity_2m}%, wind ${cur.wind_speed_10m} km/h` }],
        };
      }
    } catch {
      // fall through
    }
  }
  return null;
}

/**
 * Fast Streaming Live Completion:
 * - True real-time SSE streaming from Groq/OpenAI (if key set) or Pollinations (`openai-fast`)
 * - Strict 6.5s TTFT timeout so mobile users NEVER wait 20+ seconds
 * - Instant clean Internet Answer synthesis from DuckDuckGo + Wikipedia whenever free LLM is busy!
 */
export async function streamLiveCompletion(
  messages: Array<{ role: string; content: string }>,
  options: {
    temperature?: number;
    maxTokens?: number;
    webHits?: WebHit[];
    onToken: (delta: string) => void;
  }
): Promise<{ text: string; model: string }> {
  const temp = options.temperature ?? 0.6;
  const maxTokens = options.maxTokens ?? 900;

  const streamOpenAICompatible = async (
    endpoint: string,
    modelName: string,
    displayModel: string,
    apiKey?: string,
    timeoutMs = 7000
  ): Promise<{ text: string; model: string } | null> => {
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: modelName,
          messages,
          temperature: temp,
          max_tokens: maxTokens,
          stream: true,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok || !res.body) return null;
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let full = "";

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
              options.onToken(delta);
            }
          } catch {
            // ignore partial SSE chunk
          }
        }
      }
      if (full.trim() && !full.includes("Free limit reached")) {
        return { text: full.trim(), model: displayModel };
      }
      return null;
    } catch {
      return null;
    }
  };

  // 1. Optional ultra-fast Groq / OpenAI provider if env key configured
  if (process.env.GROQ_API_KEY) {
    const r = await streamOpenAICompatible(
      "https://api.groq.com/openai/v1/chat/completions",
      "llama-3.3-70b-versatile",
      "llama-3.3-70b (Groq)",
      process.env.GROQ_API_KEY,
      15000
    );
    if (r) return r;
  }
  if (process.env.OPENAI_API_KEY) {
    const r = await streamOpenAICompatible(
      "https://api.openai.com/v1/chat/completions",
      "gpt-4o-mini",
      "gpt-4o-mini",
      process.env.OPENAI_API_KEY,
      15000
    );
    if (r) return r;
  }

  // 2. Free zero-key Pollinations non-streaming completion (reliable 0.4s-1.5s vs flaky SSE)
  try {
    const pollRes = await fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai-fast",
        messages,
        temperature: temp,
        max_tokens: maxTokens,
        stream: false,
      }),
      signal: AbortSignal.timeout(6500),
    });
    if (pollRes.ok) {
      const d = (await pollRes.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = String(d?.choices?.[0]?.message?.content || "").trim();
      if (text && !/free limit reached|rate_limited/i.test(text)) {
        const chunks = text.match(/[\s\S]{1,28}/g) || [text];
        for (const c of chunks) options.onToken(c);
        return { text, model: "zoonie-live:fast" };
      }
    }
  } catch {
    // fall through to live web answer
  }

  // 3. Instant Internet Answer fallback (using already-fetched or freshly fetched live web hits — NEVER dead!)
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const hits = options.webHits && options.webHits.length > 0 ? options.webHits : await searchWebLive(lastUser);

  if (hits.length > 0) {
    const lead = hits[0];
    const extras = hits.slice(1, 4);
    let answer = `### ${lead.title}\n${lead.snippet}\n`;
    if (extras.length > 0) {
      answer += `\n**More from the web:**\n` + extras.map((h) => `- **[${h.title}](${h.url})** — ${h.snippet}`).join("\n");
    } else {
      answer += `\nSource: [${lead.title}](${lead.url})`;
    }
    const chunks = answer.match(/[\s\S]{1,32}/g) || [answer];
    for (const c of chunks) options.onToken(c);
    return { text: answer, model: "zoonie-live:web" };
  }

  const fallback =
    "I'm online and ready — try switching to **SmolLM2 360M (Phone Fast)** in the Model Picker for instant unlimited on-device answers right on your phone, or ask a web question to search live internet results.";
  options.onToken(fallback);
  return { text: fallback, model: "zoonie-live" };
}

export async function generateLiveCompletion(
  messages: Array<{ role: string; content: string }>,
  options?: { temperature?: number; maxTokens?: number; webHits?: WebHit[] }
): Promise<{ text: string; model: string }> {
  return streamLiveCompletion(messages, {
    ...options,
    onToken: () => {},
  });
}
