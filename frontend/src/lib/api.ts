import {
  deleteOfflineConversation,
  getOfflineMessages,
  getOrCreateOfflineUser,
  listOfflineConversations,
  saveOfflineConversation,
} from "@/lib/offlineStore";
import { MOBILE_OFFLINE_MODELS, getSavedCachedModelIds } from "@/lib/mobileLocalAI";

export function getApiBase(): string {
  if (process.env.NEXT_PUBLIC_ZOONIE_API) {
    return process.env.NEXT_PUBLIC_ZOONIE_API;
  }
  if (typeof window !== "undefined") {
    const h = window.location.hostname;
    if (h === "localhost" || h === "127.0.0.1") {
      return "http://127.0.0.1:8765";
    }
    // On live hosted domains (e.g. https://zoonieai.vercel.app), use same-origin Vercel API backend
    return "";
  }
  return "http://127.0.0.1:8765";
}

export function isLocalBackend(): boolean {
  const base = getApiBase();
  return base.startsWith("http://127.0.0.1") || base.startsWith("http://localhost");
}

// Backward-compatible constant (evaluated on client load; prefer getApiBase() for dynamic calls)
export const API_BASE =
  typeof window !== "undefined" ? getApiBase() : process.env.NEXT_PUBLIC_ZOONIE_API || "http://127.0.0.1:8765";

export const WS_BASE = API_BASE ? API_BASE.replace(/^http/, "ws") : "";

const TOKEN_KEY = "zoonie_session_token";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return (
    window.sessionStorage.getItem(TOKEN_KEY) ||
    window.localStorage.getItem(TOKEN_KEY)
  );
}

export function setStoredToken(token: string, remember: boolean) {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(TOKEN_KEY);
  if (remember) {
    window.localStorage.setItem(TOKEN_KEY, token);
  } else {
    window.sessionStorage.setItem(TOKEN_KEY, token);
  }
}

export function clearStoredToken() {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const base = getApiBase();
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      ...options,
      headers,
      credentials: "include",
    });
  } catch {
    // True Airplane-Mode / Offline Mobile PWA fallback when running without local FastAPI server!
    if (!isLocalBackend()) {
      const offlineResult = handleOfflineClientFallback(path, options);
      if (offlineResult !== undefined) {
        return offlineResult as T;
      }
    }
    throw new ApiError(
      base
        ? `Cannot reach local ZOONIE backend on ${base}. Ensure the backend service is running.`
        : "You appear to be offline. Load any On-Device Mobile Model in Models to chat completely offline.",
      0
    );
  }

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) {
        detail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // ignore json parse failure
    }
    throw new ApiError(detail, res.status);
  }

  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function streamSSE(
  path: string,
  body: Record<string, unknown>,
  onEvent: (data: Record<string, unknown>) => void,
  signal?: AbortSignal
): Promise<void> {
  const base = getApiBase();
  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    let detail = `Stream error (${res.status})`;
    try {
      const j = await res.json();
      if (j?.detail) detail = j.detail;
    } catch {
      // ignore
    }
    throw new ApiError(detail, res.status);
  }

  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      for (const line of part.split("\n")) {
        if (line.startsWith("data: ")) {
          const raw = line.slice(6).trim();
          if (!raw) continue;
          try {
            onEvent(JSON.parse(raw));
          } catch {
            // ignore malformed sse chunk
          }
        }
      }
    }
  }
}

export function buildChatWsUrl(): string {
  const base = getApiBase();
  const wsBase = base.replace(/^http/, "ws");
  const token = getStoredToken();
  const qs = token ? `?token=${encodeURIComponent(token)}` : "";
  return `${wsBase}/ws/chat${qs}`;
}

function handleOfflineClientFallback(path: string, options: RequestInit): unknown {
  const method = (options.method || "GET").toUpperCase();
  const cleanPath = path.split("?")[0];

  if (cleanPath === "/api/system/connectivity") {
    return { internet_online: false, runtime: "on-device-offline" };
  }
  if (cleanPath === "/api/auth/guest" || cleanPath === "/api/auth/me") {
    const user = getOrCreateOfflineUser();
    return { user, token: "offline-device-session" };
  }
  if (cleanPath === "/api/conversations" && method === "GET") {
    return { conversations: listOfflineConversations() };
  }
  if (cleanPath === "/api/conversations" && method === "POST") {
    let body: Record<string, unknown> = {};
    try {
      body = typeof options.body === "string" ? JSON.parse(options.body) : {};
    } catch {
      body = {};
    }
    const ts = new Date().toISOString();
    const conv = {
      id: `off_${Math.random().toString(36).slice(2, 10)}`,
      title: String(body.title || "New offline chat"),
      project_id: null,
      model_name: String(body.model_name || MOBILE_OFFLINE_MODELS[0].id),
      is_pinned: false,
      is_archived: false,
      date_bucket: "Today",
      created_at: ts,
      updated_at: ts,
    };
    saveOfflineConversation(conv);
    return { conversation: conv };
  }
  if (cleanPath.startsWith("/api/conversations/")) {
    const cid = cleanPath.replace("/api/conversations/", "");
    if (method === "DELETE") {
      deleteOfflineConversation(cid);
      return { ok: true };
    }
    const conv = listOfflineConversations().find((c) => c.id === cid) || {
      id: cid,
      title: "Offline chat",
      project_id: null,
      model_name: MOBILE_OFFLINE_MODELS[0].id,
      is_pinned: false,
      is_archived: false,
      date_bucket: "Today",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    return { conversation: conv, messages: getOfflineMessages(cid) };
  }
  if (cleanPath === "/api/models") {
    const cached = new Set(getSavedCachedModelIds());
    return {
      runtime: { running: true, version: "On-Device Offline AI", url: "device://local" },
      profiles: [
        { id: "zoonie:auto", name: "ZOONIE Offline Auto", subtitle: "Runs directly on your phone GPU/CPU", category: "On-Device", mode: "auto", temperature: 0.65 },
      ],
      installed: MOBILE_OFFLINE_MODELS.filter((m) => cached.has(m.id)).map((m) => ({
        name: m.id,
        family: m.family,
        parameter_size: m.sizeLabel,
        quantization: "Q4",
        size_bytes: 0,
        context_length: 4096,
        digest: "device-cache",
        modified_at: new Date().toISOString(),
        is_installed: true,
        is_embedding_model: false,
        runtime_status: "cached offline",
        ram_gb: m.ramGb,
      })),
      available: [],
      preferences: { default_model: MOBILE_OFFLINE_MODELS[0].id, embedding_model: null, temperature: 0.65, top_p: 0.9, max_tokens: 768, context_length: 4096, system_prompt: "" },
    };
  }
  if (cleanPath === "/api/voice/status") {
    return {
      stt: { engine: "browser-live-speech", available: true, whisper_installed: false, browser_fallback: true, setup_hint: null },
      tts: { engine: "browser-speech", binary_found: true, voices: [], available: false, voices_dir: "", setup_hint: null },
      offline_only: true,
    };
  }
  return undefined;
}
