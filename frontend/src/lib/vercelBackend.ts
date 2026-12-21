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

export async function searchWebLive(query: string): Promise<Array<{ title: string; url: string; snippet: string }>> {
  const hits: Array<{ title: string; url: string; snippet: string }> = [];
  const cleanQ = query.trim();
  if (!cleanQ) return hits;

  try {
    const ddgRes = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanQ)}&format=json&no_html=1&skip_disambig=1`,
      { signal: AbortSignal.timeout(4000) }
    );
    if (ddgRes.ok) {
      const d = await ddgRes.json();
      if (d?.AbstractText) {
        hits.push({
          title: d.Heading || cleanQ,
          url: d.AbstractURL || `https://duckduckgo.com/?q=${encodeURIComponent(cleanQ)}`,
          snippet: String(d.AbstractText).slice(0, 320),
        });
      }
      if (Array.isArray(d?.RelatedTopics)) {
        for (const item of d.RelatedTopics.slice(0, 3)) {
          if (item?.Text && item?.FirstURL) {
            hits.push({
              title: String(item.Text).split(" - ")[0].slice(0, 90),
              url: String(item.FirstURL),
              snippet: String(item.Text).slice(0, 260),
            });
          }
        }
      }
    }
  } catch {
    // ignore
  }

  if (hits.length < 2) {
    try {
      const wikiSearch = await fetch(
        `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(cleanQ)}&limit=3&format=json`,
        { signal: AbortSignal.timeout(4000) }
      );
      if (wikiSearch.ok) {
        const [, titles, , urls] = (await wikiSearch.json()) as [string, string[], string[], string[]];
        if (titles?.[0]) {
          const sumRes = await fetch(
            `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(titles[0])}`,
            { signal: AbortSignal.timeout(4000) }
          );
          if (sumRes.ok) {
            const s = await sumRes.json();
            if (s?.extract) {
              hits.push({
                title: s.title || titles[0],
                url: urls?.[0] || `https://en.wikipedia.org/wiki/${encodeURIComponent(titles[0])}`,
                snippet: String(s.extract).slice(0, 320),
              });
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  return hits.slice(0, 4);
}

export async function generateLiveCompletion(
  messages: Array<{ role: string; content: string }>,
  options?: { temperature?: number; maxTokens?: number }
): Promise<{ text: string; model: string }> {
  const temp = options?.temperature ?? 0.65;
  const maxTokens = options?.maxTokens ?? 1200;

  // 1. Optional Groq / OpenAI / OpenRouter / Gemini key if configured in Vercel env
  const groqKey = process.env.GROQ_API_KEY;
  if (groqKey) {
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${groqKey}` },
      body: JSON.stringify({ model: "llama-3.3-70b-versatile", messages, temperature: temp, max_tokens: maxTokens }),
      signal: AbortSignal.timeout(25000),
    });
    if (r.ok) {
      const data = await r.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) return { text, model: "llama-3.3-70b (Groq)" };
    }
  }

  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey}` },
      body: JSON.stringify({ model: "gpt-4o-mini", messages, temperature: temp, max_tokens: maxTokens }),
      signal: AbortSignal.timeout(25000),
    });
    if (r.ok) {
      const data = await r.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) return { text, model: "gpt-4o-mini" };
    }
  }

  // 2. Free zero-key Pollinations live text API (model: openai-fast)
  try {
    const r = await fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai-fast",
        messages,
        temperature: temp,
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(22000),
    });
    if (r.ok) {
      const data = await r.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text && !text.includes("Free limit reached")) {
        return { text, model: "zoonie-live:fast" };
      }
    }
  } catch {
    // fall through to live web synthesis
  }

  // 3. Resilient live web knowledge fallback (never crashes or returns a backend error)
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const hits = await searchWebLive(lastUser);
  if (hits.length > 0) {
    const body = hits
      .map((h) => `### ${h.title}\n${h.snippet}\n[Source](${h.url})`)
      .join("\n\n");
    return {
      text: `${body}\n\n*Tip: For unlimited high-speed offline AI responses on your own GPU, [download the ZOONIE Desktop App](/download).*`,
      model: "zoonie-live:web",
    };
  }

  return {
    text: "ZOONIE Live Cloud is online! Our free anonymous cloud tier is briefly busy right now — try again in a few seconds, or [download the ZOONIE Desktop App](/download) for unlimited, instant offline responses powered by your local GPU.",
    model: "zoonie-live",
  };
}
