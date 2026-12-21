"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUp,
  AudioLines,
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  Film,
  Globe,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { ZoonieLogo } from "@/components/ZoonieLogo";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { InlineCodeCanvas, InlineImageGallery, InlineMediaCard } from "./InlineArtifacts";
import { ModelPicker } from "./ModelPicker";
import { apiFetch, buildChatWsUrl, isLocalBackend, streamSSE } from "@/lib/api";
import {
  MOBILE_OFFLINE_MODELS,
  autoWarmCachedMobileModel,
  detectCachedMobileModels,
  generateOfflineSvgDataUrl,
  getPreferredMobileModelId,
  getSavedCachedModelIds,
  isDeviceModelId,
  loadMobileModel,
  streamMobileChat,
} from "@/lib/mobileLocalAI";
import { answerWithZeroDownloadOfflineEngine } from "@/lib/offlineFallbackEngine";
import { routeTaskAutomatically, tryDirectBrowserOnlineLLM } from "@/lib/agentRouter";
import { appendOfflineMessage, saveOfflineConversation } from "@/lib/offlineStore";
import type {
  ActiveSection,
  CatalogModel,
  ChatMessage,
  ConversationItem,
  InstalledModel,
  LibraryFileItem,
  RagSource,
  ReadyProfile,
  WebImage,
  WebSource,
} from "@/lib/types";

interface ChatWorkspaceProps {
  conversation: ConversationItem | null;
  messages: ChatMessage[];
  profiles: ReadyProfile[];
  installedModels: InstalledModel[];
  availableCatalog: CatalogModel[];
  ollamaRunning: boolean;
  modelsLoaded: boolean;
  activeModel: string;
  onChangeModel: (model: string) => void;
  onEnsureConversation: (initialTitle?: string) => Promise<ConversationItem>;
  onRefreshConversations: () => Promise<void>;
  onMessagesChange: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  onNavigate: (section: ActiveSection) => void;
  preAttachedFile?: LibraryFileItem | null;
  onClearPreAttached?: () => void;
  hasPreviousChats?: boolean;
}

function ThinkingDrawer({
  thinking,
  thinkingMs,
  isLive = false,
}: {
  thinking: string;
  thinkingMs?: number | null;
  isLive?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const secs = thinkingMs ? Math.max(1, Math.round(thinkingMs / 1000)) : null;

  return (
    <div className="mb-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-[#5a5f6d] dark:text-[#9ca3af] hover:bg-[#ececf1] dark:hover:bg-white/8 transition cursor-pointer"
      >
        {isLive ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#5b5ce6]" />
        ) : (
          <Sparkles className="h-3.5 w-3.5 text-[#5b5ce6]" />
        )}
        <span>
          {isLive
            ? `Thinking${secs ? ` (${secs}s)` : "..."}`
            : `Thought for ${secs ? `${secs} second${secs === 1 ? "" : "s"}` : "a moment"}`}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 opacity-70 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="mt-2 ml-2 border-l-2 border-[#e5e7eb] dark:border-white/15 pl-3.5 text-[13px] leading-relaxed text-[#5a5f6d] dark:text-[#9ca3af] whitespace-pre-wrap max-h-60 overflow-y-auto">
          {thinking}
        </div>
      )}
    </div>
  );
}

export function ChatWorkspace({
  conversation,
  messages,
  profiles,
  installedModels,
  availableCatalog,
  ollamaRunning,
  modelsLoaded,
  activeModel,
  onChangeModel,
  onEnsureConversation,
  onRefreshConversations,
  onMessagesChange,
  onNavigate,
  preAttachedFile,
  onClearPreAttached,
  hasPreviousChats = false,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState("");
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (hasPreviousChats || window.localStorage.getItem("zoonie_onboarding_done_v1") === "1") {
      setHasCompletedOnboarding(true);
    }
  }, [hasPreviousChats]);

  const markOnboardingDone = () => {
    setHasCompletedOnboarding(true);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("zoonie_onboarding_done_v1", "1");
    }
  };
  const [chatMode, setChatMode] = useState<"auto" | "code" | "image" | "video">("auto");
  const [webEnabled, setWebEnabled] = useState(true);
  const [internetOnline, setInternetOnline] = useState<boolean | null>(null);
  const [cachedOfflineCount, setCachedOfflineCount] = useState<number>(0);
  const [cachingOfflinePct, setCachingOfflinePct] = useState<number | null>(null);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [streamingThinking, setStreamingThinking] = useState("");
  const [streamingThinkingMs, setStreamingThinkingMs] = useState<number>(0);
  const [streamingContent, setStreamingContent] = useState("");
  const [streamingSources, setStreamingSources] = useState<RagSource[]>([]);
  const [streamingWebSources, setStreamingWebSources] = useState<WebSource[]>([]);
  const [streamingWebImages, setStreamingWebImages] = useState<WebImage[]>([]);
  const [streamingMemories, setStreamingMemories] = useState<
    Array<{ id: string; title: string; category: string }>
  >([]);
  const [liveTokens, setLiveTokens] = useState(0);
  const [chatError, setChatError] = useState<{ code?: string; text: string } | null>(null);

  const [attachedFiles, setAttachedFiles] = useState<LibraryFileItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");

  // Mic local transcription state
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const sseAbortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const tasksMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (tasksMenuRef.current && !tasksMenuRef.current.contains(e.target as Node)) {
        setTasksOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const chatModels = installedModels.filter((m) => !m.is_embedding_model);

  useEffect(() => {
    if (preAttachedFile) {
      setAttachedFiles((prev) =>
        prev.some((f) => f.id === preAttachedFile.id) ? prev : [...prev, preAttachedFile]
      );
      onClearPreAttached?.();
    }
  }, [preAttachedFile, onClearPreAttached]);

  useEffect(() => {
    const checkNet = () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setInternetOnline(false);
        return;
      }
      apiFetch<{ internet_online: boolean }>("/api/system/connectivity")
        .then((r) => setInternetOnline(r.internet_online))
        .catch(() => setInternetOnline(false));
    };
    const onOffline = () => setInternetOnline(false);
    const onOnline = () => {
      setInternetOnline(true);
      checkNet();
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    checkNet();
    // Detect cached on-device models in IndexedDB & silently warm up in background so offline replies start instantly!
    if (!isLocalBackend()) {
      void detectCachedMobileModels().then((ids) => {
        setCachedOfflineCount(ids.length);
        if (ids.length > 0) {
          void autoWarmCachedMobileModel();
        }
      });
    }
    const timer = setInterval(checkNet, 30000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  const handleEnableOfflineAI = async () => {
    if (cachingOfflinePct !== null) return;
    setCachingOfflinePct(2);
    setChatError(null);
    try {
      await loadMobileModel(MOBILE_OFFLINE_MODELS[0].id, (info) => {
        setCachingOfflinePct(info.percent);
      });
      const ids = await detectCachedMobileModels();
      setCachedOfflineCount(ids.length);
    } catch (err) {
      setChatError({
        text: err instanceof Error ? err.message : "Connect to the internet once to download Offline AI.",
      });
    } finally {
      setCachingOfflinePct(null);
    }
  };

  useEffect(() => {
    if (messages.length > 0 || streamingContent) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, streamingContent]);

  // Unified event handler for both Local WebSocket and Vercel Live SSE
  const handleStreamEvent = (data: Record<string, unknown>) => {
    if (data.type === "user_message" && data.message) {
      onMessagesChange((prev) => [...prev, data.message as ChatMessage]);
      void onRefreshConversations();
    } else if (data.type === "start") {
      setStreaming(true);
      setStatusText(String(data.status_text || ""));
      setStreamingThinking("");
      setStreamingThinkingMs(0);
      setStreamingContent("");
      setStreamingSources((data.sources as RagSource[]) || []);
      setStreamingWebSources((data.web_sources as WebSource[]) || []);
      setStreamingWebImages((data.web_images as WebImage[]) || []);
      setStreamingMemories((data.memories as Array<{ id: string; title: string; category: string }>) || []);
      setLiveTokens(0);
      setChatError(null);
    } else if (data.type === "status") {
      setStatusText(String(data.status_text || ""));
    } else if (data.type === "thinking") {
      setStreamingThinking((prev) => prev + String(data.delta || ""));
      if (typeof data.thinking_ms === "number") {
        setStreamingThinkingMs(data.thinking_ms);
      }
    } else if (data.type === "token") {
      setStreamingContent((prev) => prev + String(data.delta || ""));
      setLiveTokens(Number(data.tokens || 0));
    } else if (data.type === "done") {
      setStreaming(false);
      setStatusText("");
      setStreamingThinking("");
      setStreamingThinkingMs(0);
      setStreamingContent("");
      if (data.message) {
        const msg = data.message as ChatMessage;
        if (!isLocalBackend() && msg.conversation_id) {
          appendOfflineMessage(msg.conversation_id, msg);
        }
        onMessagesChange((prev) => {
          const idx = prev.findIndex((m) => m.id === msg.id);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = msg;
            return copy;
          }
          return [...prev, msg];
        });
      }
      setStreamingWebImages([]);
      void onRefreshConversations();
    } else if (data.type === "error") {
      setStreaming(false);
      setStreamingContent("");
      setChatError({ code: data.code ? String(data.code) : undefined, text: String(data.error || "Inference failed.") });
    }
  };

  // Persistent WebSocket lifecycle (used for local FastAPI backend)
  const getSocket = async (): Promise<WebSocket> => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      return wsRef.current;
    }
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(buildChatWsUrl());
      ws.onopen = () => {
        wsRef.current = ws;
        resolve(ws);
      };
      ws.onerror = () => reject(new Error("WebSocket connection to local backend failed."));
      ws.onmessage = (evt) => {
        try {
          handleStreamEvent(JSON.parse(evt.data));
        } catch {
          // ignore parse errors
        }
      };
      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        setStreaming(false);
      };
    });
  };

  const runLiveSSE = async (payload: Record<string, unknown>) => {
    sseAbortRef.current?.abort();
    const ctrl = new AbortController();
    sseAbortRef.current = ctrl;
    try {
      await streamSSE(
        "/api/chat/stream",
        {
          ...payload,
          history: messages.slice(-12).map((m) => ({ role: m.role, content: m.content })),
        },
        handleStreamEvent,
        ctrl.signal
      );
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        setStreaming(false);
        setChatError({ text: err instanceof Error ? err.message : "Live chat stream failed." });
      }
    } finally {
      if (sseAbortRef.current === ctrl) sseAbortRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      wsRef.current?.close();
      sseAbortRef.current?.abort();
    };
  }, []);

  const runOnDeviceMobileChat = async (
    conv: ConversationItem,
    content: string,
    modeToUse: "auto" | "code" | "image" | "video",
    action: "send" | "regenerate" | "continue",
    opts?: { skipUserMessage?: boolean; preFetchedWebSources?: WebSource[]; preFetchedWebImages?: WebImage[] }
  ) => {
    sseAbortRef.current?.abort();
    const ctrl = new AbortController();
    sseAbortRef.current = ctrl;

    const isOnlineNow = typeof navigator !== "undefined" ? navigator.onLine : false;
    const plan = routeTaskAutomatically(content, modeToUse, { webEnabled, isOnline: isOnlineNow });
    const chosenDeviceModel = isDeviceModelId(activeModel)
      ? activeModel
      : plan.recommendedMobileModelId || getPreferredMobileModelId() || MOBILE_OFFLINE_MODELS[0].id;

    const nowIso = new Date().toISOString();
    if (action === "send" && !opts?.skipUserMessage) {
      const userMsg: ChatMessage = {
        id: `u_${Date.now()}`,
        conversation_id: conv.id,
        role: "user",
        content,
        model_name: null,
        tokens_generated: 0,
        latency_ms: 0,
        metadata: { mode: plan.kind },
        created_at: nowIso,
        updated_at: nowIso,
      };
      appendOfflineMessage(conv.id, userMsg);
      saveOfflineConversation({ ...conv, title: conv.title === "New chat" ? content.slice(0, 60) : conv.title, updated_at: nowIso });
      onMessagesChange((prev) => [...prev, userMsg]);
    }

    // Offline Image Generation — works whenever in Offline Mode (Web OFF, Airplane Mode, or Offline Omni selected!)
    if (plan.kind === "image" && action === "send") {
      const cleanPrompt = content.replace(/^\/image\s+/i, "").trim() || content;
      const svgUrl = generateOfflineSvgDataUrl(cleanPrompt);
      const aMsg: ChatMessage = {
        id: `a_${Date.now()}`,
        conversation_id: conv.id,
        role: "assistant",
        content: `Created offline on your device for: **${cleanPrompt}**`,
        model_name: "ZOONIE Offline Omni · Image",
        tokens_generated: 0,
        latency_ms: 45,
        metadata: {
          media: {
            kind: "image",
            item: {
              id: `svg_${Date.now()}`,
              filename: "zoonie_offline_art.svg",
              prompt: cleanPrompt,
              engine: "ZOONIE Offline Omni Art",
              width: 800,
              height: 800,
              url: svgUrl,
            },
          },
        },
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      appendOfflineMessage(conv.id, aMsg);
      onMessagesChange((prev) => [...prev, aMsg]);
      void onRefreshConversations();
      return;
    }

    setStreaming(true);
    setStatusText(`${plan.label} · Loading offline model...`);
    setStreamingContent("");
    setStreamingThinking("");
    setStreamingThinkingMs(0);
    setStreamingWebSources(opts?.preFetchedWebSources || []);
    setStreamingWebImages(opts?.preFetchedWebImages || []);
    setLiveTokens(0);
    setChatError(null);

    let full = "";
    let thinkingBuf = "";
    let inThink = false;
    const thinkStart = performance.now();

    try {
      let sys = plan.systemPrompt;
      if (opts?.preFetchedWebSources && opts.preFetchedWebSources.length > 0) {
        sys +=
          "\n\nLive Internet Search Results (use these facts to answer accurately):\n" +
          opts.preFetchedWebSources.map((w, i) => `[${i + 1}] ${w.title}: ${w.snippet}`).join("\n");
      }

      const historyMsgs: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
        { role: "system", content: sys },
        ...messages.slice(-4).map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
      ];
      if (action === "continue") {
        historyMsgs.push({ role: "user", content: "Continue directly from where you left off." });
      } else {
        historyMsgs.push({ role: "user", content });
      }

      const res = await streamMobileChat(historyMsgs, {
        modelId: chosenDeviceModel,
        temperature: plan.temperature,
        maxTokens: Math.min(plan.maxTokens, 320),
        signal: ctrl.signal,
        onLoadProgress: (info) => {
          setStatusText(`${plan.label} · ${info.text} (${info.percent}%)`);
        },
        onToken: (delta, toks) => {
          setStatusText("");
          setLiveTokens(toks);
          let rem = delta;
          while (rem) {
            if (!inThink) {
              const iOpen = rem.indexOf("<think>");
              if (iOpen !== -1) {
                const before = rem.slice(0, iOpen);
                if (before) {
                  full += before;
                  setStreamingContent(full);
                }
                inThink = true;
                rem = rem.slice(iOpen + 7);
              } else {
                full += rem;
                setStreamingContent(full);
                rem = "";
              }
            } else {
              const iClose = rem.indexOf("</think>");
              if (iClose !== -1) {
                thinkingBuf += rem.slice(0, iClose);
                setStreamingThinking(thinkingBuf);
                setStreamingThinkingMs(Math.round(performance.now() - thinkStart));
                inThink = false;
                rem = rem.slice(iClose + 8);
              } else {
                thinkingBuf += rem;
                setStreamingThinking(thinkingBuf);
                setStreamingThinkingMs(Math.round(performance.now() - thinkStart));
                rem = "";
              }
            }
          }
        },
      });

      const finalText = (full || res.content).trim() || "Done.";
      const aMsg: ChatMessage = {
        id: `a_${Date.now()}`,
        conversation_id: conv.id,
        role: "assistant",
        content: finalText,
        model_name: `ZOONIE Offline Omni`,
        tokens_generated: res.tokens,
        latency_ms: res.latencyMs,
        metadata: {
          tokens_per_second: res.tokensPerSecond,
          web_sources: opts?.preFetchedWebSources || [],
          web_images: opts?.preFetchedWebImages || [],
          thinking: thinkingBuf.trim() || undefined,
          thinking_ms: thinkingBuf.trim() ? Math.round(performance.now() - thinkStart) : undefined,
        },
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      appendOfflineMessage(conv.id, aMsg);
      onMessagesChange((prev) => [...prev, aMsg]);
      setCachedOfflineCount((c) => Math.max(c, getSavedCachedModelIds().length));
      void onRefreshConversations();
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        const msg = err instanceof Error ? err.message : "";
        const offlineFallbackNeeded =
          msg === "OFFLINE_NO_CACHED_MODEL" ||
          msg === "OFFLINE_MODEL_LOAD_FAILED" ||
          (typeof navigator !== "undefined" && !navigator.onLine);

        if (offlineFallbackNeeded) {
          // Never leave the user with a dead error in Airplane Mode — answer immediately with the built-in zero-download offline engine!
          const builtIn = answerWithZeroDownloadOfflineEngine(content);
          const aMsg: ChatMessage = {
            id: `a_${Date.now()}`,
            conversation_id: conv.id,
            role: "assistant",
            content: builtIn.content,
            model_name: "ZOONIE Offline Instant",
            tokens_generated: Math.ceil(builtIn.content.length / 4),
            latency_ms: 40,
            metadata: { tokens_per_second: 120 },
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          appendOfflineMessage(conv.id, aMsg);
          onMessagesChange((prev) => [...prev, aMsg]);
          void onRefreshConversations();
        } else {
          setChatError({
            text: msg || "On-device offline model could not start. Tap Enable Offline AI in the top bar.",
          });
        }
      }
    } finally {
      setStreaming(false);
      setStatusText("");
      setStreamingContent("");
      setStreamingThinking("");
      setStreamingWebImages([]);
      if (sseAbortRef.current === ctrl) sseAbortRef.current = null;
    }
  };

  /**
   * Smart Live Online Agent Flow (for https://zoonieai.vercel.app on phones & browsers):
   * 1. Auto-selects the right specialist agent (Coding, Reasoning, Web Research, Writing, Image, Video, Fast Chat).
   * 2. Uses direct browser -> free AI streaming (user's own IP, bypassing Vercel shared-IP limits!) grounded with live internet search from /api/search.
   * 3. If free cloud LLM is busy, seamlessly falls back to live internet synthesis OR the phone's fast on-device offline AI!
   */
  const runOnlineSmartAgent = async (
    conv: ConversationItem,
    content: string,
    modeToUse: "auto" | "code" | "image" | "video",
    action: "send" | "regenerate" | "continue"
  ) => {
    const plan = routeTaskAutomatically(content, modeToUse, { webEnabled, isOnline: true });

    // Delegate image & video directly to live Vercel endpoint (FLUX / Motion Reel)
    if (plan.kind === "image" || plan.kind === "video") {
      await runLiveSSE({
        type: "send",
        action,
        conversation_id: conv.id,
        content,
        model: activeModel,
        mode: plan.kind,
        web_enabled: webEnabled,
      });
      return;
    }

    sseAbortRef.current?.abort();
    const ctrl = new AbortController();
    sseAbortRef.current = ctrl;

    const nowIso = new Date().toISOString();
    if (action === "send") {
      const userMsg: ChatMessage = {
        id: `u_${Date.now()}`,
        conversation_id: conv.id,
        role: "user",
        content,
        model_name: null,
        tokens_generated: 0,
        latency_ms: 0,
        metadata: { mode: plan.kind },
        created_at: nowIso,
        updated_at: nowIso,
      };
      appendOfflineMessage(conv.id, userMsg);
      saveOfflineConversation({ ...conv, title: conv.title === "New chat" ? content.slice(0, 60) : conv.title, updated_at: nowIso });
      onMessagesChange((prev) => [...prev, userMsg]);
    }

    setStreaming(true);
    setStatusText(plan.needsWebSearch ? `${plan.label} · Searching the internet...` : `${plan.label} · Thinking...`);
    setStreamingContent("");
    setStreamingThinking("");
    setStreamingWebSources([]);
    setStreamingWebImages([]);
    setLiveTokens(0);
    setChatError(null);

    let webSources: WebSource[] = [];
    let webImages: WebImage[] = [];
    try {
      // 1. Live internet search + inline pictures + instant check (greetings/math/live weather) via /api/search
      // Skip web search on pure coding/writing prompts so they start answering immediately!
      const isShortInstantCandidate =
        content.length <= 42 &&
        (/^(hi|hello|hey|yo|good |namaste|hii+|heyy+)/i.test(content) ||
          /\d+\s*[+\-*/x×]\s*\d+/.test(content) ||
          /\bweather\b/i.test(content));

      if (action === "send" && (plan.needsWebSearch || isShortInstantCandidate)) {
        try {
          const sr = await apiFetch<{
            instant: { text: string; model: string; webSources?: WebSource[] } | null;
            results: WebSource[];
            images?: WebImage[];
          }>("/api/search", {
            method: "POST",
            body: JSON.stringify({ query: content, include_images: plan.wantsImages }),
          });
          if (sr.instant) {
            const aMsg: ChatMessage = {
              id: `a_${Date.now()}`,
              conversation_id: conv.id,
              role: "assistant",
              content: sr.instant.text,
              model_name: `${plan.label} · ${sr.instant.model}`,
              tokens_generated: Math.ceil(sr.instant.text.length / 4),
              latency_ms: 250,
              metadata: { web_sources: sr.instant.webSources || [], tokens_per_second: 100 },
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            appendOfflineMessage(conv.id, aMsg);
            onMessagesChange((prev) => [...prev, aMsg]);
            setStreaming(false);
            setStatusText("");
            return;
          }
          if (plan.needsWebSearch && Array.isArray(sr.results)) {
            webSources = sr.results;
            setStreamingWebSources(webSources);
          }
          if (plan.wantsImages && Array.isArray(sr.images) && sr.images.length > 0) {
            webImages = sr.images;
            setStreamingWebImages(webImages);
          }
        } catch {
          // proceed without search if /api/search fails
        }
      }

      // 2. Direct browser -> Online Free LLM (user's own IP, grounded with live internet sources!)
      setStatusText(webSources.length > 0 ? `${plan.label} · Synthesizing ${webSources.length} web sources...` : `${plan.label} · Answering...`);
      let sys = plan.systemPrompt;
      if (webSources.length > 0) {
        sys +=
          "\n\nLive Internet Search Results (answer accurately from these fresh results and cite titles naturally):\n" +
          webSources.map((w, i) => `[${i + 1}] ${w.title}: ${w.snippet} (${w.url})`).join("\n");
      }

      const llmMsgs: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
        { role: "system", content: sys },
        ...messages.slice(-8).map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
        { role: "user", content: action === "continue" ? "Continue directly from where you left off." : content },
      ];

      let streamed = "";
      const directRes = await tryDirectBrowserOnlineLLM(llmMsgs, {
        temperature: plan.temperature,
        maxTokens: plan.maxTokens,
        signal: ctrl.signal,
        onToken: (delta, toks) => {
          setStatusText("");
          streamed += delta;
          setStreamingContent(streamed);
          setLiveTokens(toks);
        },
      });

      if (directRes && directRes.content) {
        const aMsg: ChatMessage = {
          id: `a_${Date.now()}`,
          conversation_id: conv.id,
          role: "assistant",
          content: directRes.content,
          model_name: `${plan.label} · Online`,
          tokens_generated: directRes.tokens,
          latency_ms: directRes.latencyMs,
          metadata: { web_sources: webSources, web_images: webImages, tokens_per_second: directRes.tokensPerSecond },
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        appendOfflineMessage(conv.id, aMsg);
        onMessagesChange((prev) => [...prev, aMsg]);
        setStreaming(false);
        setStatusText("");
        setStreamingContent("");
        setStreamingWebImages([]);
        void onRefreshConversations();
        return;
      }

      // 3. If free online cloud is on cooldown:
      //    - If user asked for pictures/visual web facts AND we have live photos/web sources, deliver them cleanly in <1s!
      //    - Else if user ALREADY has an on-device model cached in IndexedDB, answer immediately on-device!
      //    - Else seamlessly load the lightweight ~198 MB on-device AI (WebGPU IndexedDB -> WASM fallback)!
      const hasCachedDeviceModel = getSavedCachedModelIds().length > 0;
      const preferInstantVisualWeb =
        (webImages.length > 0 || (!hasCachedDeviceModel && webSources.length > 0)) &&
        plan.kind !== "code" &&
        plan.kind !== "writer";

      if (preferInstantVisualWeb && (webSources.length > 0 || webImages.length > 0)) {
        const lead = webSources[0];
        const extras = webSources.slice(1, 4);
        let ans = lead ? `### ${lead.title}\n${lead.snippet}\n` : `Here are pictures for **${content}**.`;
        if (extras.length > 0) {
          ans += `\n**More from the web:**\n` + extras.map((h) => `- **[${h.title}](${h.url})** — ${h.snippet}`).join("\n");
        }
        const aMsg: ChatMessage = {
          id: `a_${Date.now()}`,
          conversation_id: conv.id,
          role: "assistant",
          content: ans,
          model_name: `${plan.label} · Live Web`,
          tokens_generated: Math.ceil(ans.length / 4),
          latency_ms: 450,
          metadata: { web_sources: webSources, web_images: webImages },
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        appendOfflineMessage(conv.id, aMsg);
        onMessagesChange((prev) => [...prev, aMsg]);
        setStreaming(false);
        setStatusText("");
        setStreamingWebImages([]);
        void onRefreshConversations();
        return;
      }

      // Seamless automatic handoff to fast On-Device Offline AI (~198 MB SmolLM2-360M / Qwen2.5-Coder-0.5B)
      setStreaming(false);
      await runOnDeviceMobileChat(conv, content, modeToUse, action, {
        skipUserMessage: true,
        preFetchedWebSources: webSources,
        preFetchedWebImages: webImages,
      });
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        setStreaming(false);
        setChatError({ text: err instanceof Error ? err.message : "Could not generate answer." });
      }
    } finally {
      if (sseAbortRef.current === ctrl) sseAbortRef.current = null;
    }
  };

  const handleSend = async (
    overrideText?: string,
    overrideMode?: "auto" | "code" | "image" | "video",
    extraImageFilenames?: string[]
  ) => {
    const content = (overrideText ?? input).trim();
    if (!content || streaming) return;
    markOnboardingDone();
    const modeToUse = overrideMode ?? chatMode;
    setChatError(null);
    setInput("");

    try {
      const conv = conversation || (await onEnsureConversation(content.slice(0, 60)));
      const useOnDevice =
        isDeviceModelId(activeModel) ||
        (!isLocalBackend() && typeof navigator !== "undefined" && !navigator.onLine) ||
        (!isLocalBackend() && !webEnabled);

      if (useOnDevice) {
        void runOnDeviceMobileChat(conv, content, modeToUse, "send");
      } else if (isLocalBackend()) {
        const ws = await getSocket();
        ws.send(
          JSON.stringify({
            type: "send",
            conversation_id: conv.id,
            content,
            model: activeModel,
            mode: modeToUse,
            web_enabled: webEnabled,
            file_ids: attachedFiles.map((f) => f.id),
            image_filenames: extraImageFilenames || [],
          })
        );
      } else {
        void runOnlineSmartAgent(conv, content, modeToUse, "send");
      }
      setAttachedFiles([]);
      if (modeToUse !== "auto") setChatMode("auto");
    } catch (err) {
      setChatError({
        text: err instanceof Error ? err.message : "Unable to send message to backend.",
      });
    }
  };

  const handleStop = () => {
    if (sseAbortRef.current) {
      sseAbortRef.current.abort();
      sseAbortRef.current = null;
      setStreaming(false);
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "stop" }));
    }
  };

  const handleRegenerate = async () => {
    if (!conversation || streaming) return;
    setChatError(null);
    try {
      onMessagesChange((prev) => {
        if (prev.length && prev[prev.length - 1].role === "assistant") {
          return prev.slice(0, -1);
        }
        return prev;
      });
      const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content || "";
      if (isLocalBackend()) {
        const ws = await getSocket();
        ws.send(JSON.stringify({ type: "regenerate", conversation_id: conversation.id, model: activeModel }));
      } else if (isDeviceModelId(activeModel) || !navigator.onLine || !webEnabled) {
        void runOnDeviceMobileChat(conversation, lastUser, "auto", "regenerate");
      } else {
        void runOnlineSmartAgent(conversation, lastUser, "auto", "regenerate");
      }
    } catch (err) {
      setChatError({ text: err instanceof Error ? err.message : "Regenerate failed." });
    }
  };

  const handleContinue = async () => {
    if (!conversation || streaming) return;
    setChatError(null);
    try {
      if (isLocalBackend()) {
        const ws = await getSocket();
        ws.send(JSON.stringify({ type: "continue", conversation_id: conversation.id, model: activeModel }));
      } else if (isDeviceModelId(activeModel) || !navigator.onLine || !webEnabled) {
        void runOnDeviceMobileChat(conversation, "Continue", "auto", "continue");
      } else {
        void runOnlineSmartAgent(conversation, "Continue", "auto", "continue");
      }
    } catch (err) {
      setChatError({ text: err instanceof Error ? err.message : "Continue failed." });
    }
  };

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || !files.length) return;
    setUploading(true);
    setChatError(null);
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("folder", "Chat Attachments");
        if (conversation?.project_id) {
          fd.append("project_id", conversation.project_id);
        }
        const res = await apiFetch<{ file: LibraryFileItem }>("/api/library/upload", {
          method: "POST",
          body: fd,
        });
        setAttachedFiles((prev) => [...prev, res.file]);
      }
    } catch (err) {
      setChatError({
        text: err instanceof Error ? err.message : "Document upload failed.",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleSaveEdit = async (msgId: string) => {
    if (!editingText.trim()) return;
    try {
      const res = await apiFetch<{ message: ChatMessage }>(`/api/messages/${msgId}`, {
        method: "PATCH",
        body: JSON.stringify({ content: editingText.trim() }),
      });
      onMessagesChange((prev) => prev.map((m) => (m.id === msgId ? res.message : m)));
      setEditingId(null);
    } catch (err) {
      setChatError({ text: err instanceof Error ? err.message : "Could not edit message." });
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    try {
      await apiFetch(`/api/messages/${msgId}`, { method: "DELETE" });
      onMessagesChange((prev) => prev.filter((m) => m.id !== msgId));
    } catch (err) {
      setChatError({ text: err instanceof Error ? err.message : "Could not delete message." });
    }
  };

  const handleToggleMic = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      audioChunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        const fd = new FormData();
        fd.append("audio", blob, "voice.webm");
        try {
          const res = await apiFetch<{ text: string }>("/api/voice/transcribe", {
            method: "POST",
            body: fd,
          });
          if (res.text) setInput((prev) => (prev ? `${prev} ${res.text}` : res.text));
        } catch (err) {
          setChatError({
            text:
              err instanceof Error
                ? err.message
                : "Offline speech recognition is not set up yet. Open Voice Assistant for setup instructions.",
          });
        }
      };
      mediaRecorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setChatError({ text: "Microphone access was denied by the browser." });
    }
  };

  const lastMessage = messages[messages.length - 1];

  return (
    <div className="relative flex h-full flex-col bg-[#f8f9fc] dark:bg-[#0f1015]">
      {/* Desktop Chat Header (hidden on mobile < md so there is ONLY ONE sleek ChatGPT-style top bar!) */}
      <div className="hidden md:flex relative z-20 items-center justify-between gap-3 px-5 py-3 bg-white/75 dark:bg-[#13151c]/75 backdrop-blur-md border-b border-[#e5e7eb]/80 dark:border-white/8">
        <div className="min-w-0 flex items-center gap-2.5">
          <h2 className="truncate text-sm font-semibold text-[#111217] dark:text-[#f3f4f6]">
            {conversation?.title || "New Chat"}
          </h2>
          {conversation?.project_id && (
            <span className="rounded-full bg-[#5b5ce6]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#5b5ce6]">
              Project
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!isLocalBackend() && (
            cachedOfflineCount > 0 ? (
              <span
                title="Full neural AI model is cached in IndexedDB and works in Airplane Mode"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                <span>Offline Ready</span>
              </span>
            ) : cachingOfflinePct !== null ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#5b5ce6]/35 bg-[#5b5ce6]/10 px-2.5 py-1 text-[11px] font-medium text-[#5b5ce6]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Caching Offline {cachingOfflinePct}%</span>
              </span>
            ) : internetOnline !== false ? (
              <button
                type="button"
                onClick={() => void handleEnableOfflineAI()}
                title="Download 198 MB SmolLM2 360M once so chat works completely offline in Airplane Mode"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#5b5ce6]/35 bg-[#5b5ce6]/8 px-2.5 py-1 text-[11px] font-semibold text-[#5b5ce6] hover:bg-[#5b5ce6]/16 transition cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Enable Offline AI</span>
              </button>
            ) : null
          )}

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              webEnabled && internetOnline
                ? "border-sky-500/30 bg-sky-500/8 text-sky-700 dark:text-sky-300"
                : internetOnline === false
                  ? "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200"
                  : "border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#171921] text-[#5a5f6d] dark:text-[#9ca3af]"
            }`}
          >
            {webEnabled && internetOnline ? (
              <>
                <Globe className="h-3.5 w-3.5 text-sky-500" />
                <span>Online + Local</span>
              </>
            ) : internetOnline === false ? (
              <>
                <WifiOff className="h-3.5 w-3.5 text-amber-500" />
                <span>Offline Mode</span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                <span>
                  {isLocalBackend() && modelsLoaded
                    ? `${installedModels.length} Offline Models`
                    : "Offline Local"}
                </span>
              </>
            )}
          </span>
        </div>
      </div>

      {/* Main Message Feed */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto max-w-3xl space-y-5 sm:space-y-6">
          {/* Compact Mobile-Only Offline AI Ready / Download Pill (only shown when offline or downloading, zero extra header bar!) */}
          {!isLocalBackend() && (internetOnline === false || cachingOfflinePct !== null || cachedOfflineCount === 0) && (
            <div className="flex items-center justify-center md:hidden">
              {cachingOfflinePct !== null ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#5b5ce6]/35 bg-[#5b5ce6]/10 px-3 py-1 text-[11px] font-medium text-[#5b5ce6]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Caching Offline AI {cachingOfflinePct}%</span>
                </span>
              ) : internetOnline === false ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-3 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-200">
                  <WifiOff className="h-3 w-3 text-amber-500" />
                  <span>{cachedOfflineCount > 0 ? "Offline Mode · Neural AI Ready" : "Offline Mode"}</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleEnableOfflineAI()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#5b5ce6]/30 bg-white dark:bg-[#171921] px-3 py-1 text-[11px] font-medium text-[#5b5ce6] shadow-2xs active:scale-95 transition cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  <span>Download Offline AI (276 MB)</span>
                </button>
              )}
            </div>
          )}
          {messages.length === 0 && !streaming ? (
            hasCompletedOnboarding && !(isLocalBackend() && modelsLoaded && (!ollamaRunning || chatModels.length === 0)) ? (
              <div className="flex min-h-[42vh] flex-col items-center justify-center text-center animate-zoonie-enter">
                <ZoonieLogo variant="mark" className="h-10 sm:h-12 w-auto opacity-85" />
              </div>
            ) : (
            <div className="relative flex flex-col items-center justify-start pt-4 pb-4 sm:py-14 text-center animate-zoonie-enter">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-2 h-32 w-56 rounded-full blur-3xl opacity-45 dark:opacity-25"
                style={{
                  background: "radial-gradient(circle, rgba(91,92,230,0.22) 0%, transparent 70%)",
                }}
              />
              <ZoonieLogo variant="mark" className="relative h-9 sm:h-12 w-auto mb-3 sm:mb-5" />
              <h1 className="relative text-xl sm:text-3xl font-bold tracking-tight">
                What can I help with?
              </h1>
              <p className="relative mt-1.5 max-w-md text-xs sm:text-sm text-[#5a5f6d] dark:text-[#9ca3af]">
                Private online &amp; offline assistant for chat, code, images, voice, and files.
              </p>

              {isLocalBackend() && modelsLoaded && (!ollamaRunning || chatModels.length === 0) ? (
                <div className="mt-6 w-full max-w-md rounded-2xl border border-amber-500/30 bg-amber-500/8 p-4 text-left text-xs text-amber-900 dark:text-amber-200">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4" />
                    {ollamaRunning
                      ? "No local AI model installed yet"
                      : "Ollama local runtime is not running"}
                  </p>
                  <p className="mt-1 opacity-90">
                    {ollamaRunning
                      ? "ZOONIE never falls back to cloud models. Download a local model (such as qwen2.5-coder:3b or llama3.2:3b) from Model Manager."
                      : "Start Ollama on this device to enable private offline inference."}
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate("models")}
                    className="mt-3 rounded-xl bg-[#111217] dark:bg-white px-3.5 py-1.5 text-xs font-semibold text-white dark:text-[#111217] cursor-pointer"
                  >
                    Open Model Manager
                  </button>
                </div>
              ) : (
                <div className="relative mt-5 sm:mt-8 grid w-full grid-cols-2 gap-2.5 sm:gap-3 text-left">
                  <button
                    type="button"
                    onClick={() => {
                      setChatMode("code");
                      setInput("Build a clean interactive Pomodoro timer web app in HTML");
                      textareaRef.current?.focus();
                    }}
                    className="group rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#171921] p-3 sm:p-4 shadow-[0_2px_10px_rgba(17,18,23,0.03)] transition hover:border-[#5b5ce6]/60 hover:shadow-md cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-semibold text-[#5b5ce6]">
                      <Code2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                      <span className="truncate">Write Code</span>
                    </div>
                    <p className="mt-1 text-xs sm:text-sm font-medium text-[#111217] dark:text-[#f3f4f6] line-clamp-2">
                      Build &amp; preview HTML, Python, or JS in chat
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setChatMode("image");
                      setInput("Minimalist futuristic glass city glowing at twilight");
                      textareaRef.current?.focus();
                    }}
                    className="group rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#171921] p-3 sm:p-4 shadow-[0_2px_10px_rgba(17,18,23,0.03)] transition hover:border-emerald-500/60 hover:shadow-md cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <ImageIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                      <span className="truncate">Create Image</span>
                    </div>
                    <p className="mt-1 text-xs sm:text-sm font-medium text-[#111217] dark:text-[#f3f4f6] line-clamp-2">
                      Draw pictures &amp; artwork right in chat
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setChatMode("video");
                      setInput("A cinematic launch trailer introducing ZOONIE offline AI");
                      textareaRef.current?.focus();
                    }}
                    className="group rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#171921] p-3 sm:p-4 shadow-[0_2px_10px_rgba(17,18,23,0.03)] transition hover:border-purple-500/60 hover:shadow-md cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-semibold text-purple-600 dark:text-purple-400">
                      <Film className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                      <span className="truncate">Create Video</span>
                    </div>
                    <p className="mt-1 text-xs sm:text-sm font-medium text-[#111217] dark:text-[#f3f4f6] line-clamp-2">
                      Direct scenes &amp; storyboards in chat
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSend("Show me pictures of Taj Mahal")}
                    className="group rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#171921] p-3 sm:p-4 shadow-[0_2px_10px_rgba(17,18,23,0.03)] transition hover:border-amber-500/60 hover:shadow-md cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-semibold text-amber-600 dark:text-amber-400">
                      <Sparkles className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                      <span className="truncate">Visual Search</span>
                    </div>
                    <p className="mt-1 text-xs sm:text-sm font-medium text-[#111217] dark:text-[#f3f4f6] line-clamp-2">
                      Explore topics with live photos &amp; web facts
                    </p>
                  </button>
                </div>
              )}
            </div>
            )
          ) : (
            <>
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`group flex gap-4 ${
                    msg.role === "user" ? "justify-end" : "justify-start items-start"
                  }`}
                >
                  {msg.role === "assistant" && (
                    <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#e5e7eb] dark:border-white/12 bg-white dark:bg-[#1b1d23] p-1.5 shadow-2xs">
                      <ZoonieLogo variant="mark" className="h-4 w-auto" />
                    </div>
                  )}

                  <div
                    className={
                      msg.role === "user"
                        ? "max-w-[78%] rounded-3xl bg-[#ececf1] dark:bg-[#2a2d37] px-5 py-3 text-[15px] text-[#0d0d0d] dark:text-[#ececec]"
                        : "min-w-0 flex-1 pt-0.5"
                    }
                  >
                    {editingId === msg.id ? (
                      <div className="space-y-2">
                        <textarea
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          rows={3}
                          className="w-full rounded-xl border border-[#5b5ce6] bg-white dark:bg-[#141519] p-2.5 text-sm text-[#0d0d0d] dark:text-white outline-none"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-full px-3 py-1 text-xs font-medium text-[#5a5f6d] hover:bg-black/5 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveEdit(msg.id)}
                            className="rounded-full bg-[#111217] dark:bg-white px-3.5 py-1 text-xs font-semibold text-white dark:text-[#111217] cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : msg.role === "user" ? (
                      <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                    ) : (
                      <>
                        {/* ChatGPT-style Collapsible Thinking Accordion */}
                        {msg.metadata?.thinking && (
                          <ThinkingDrawer
                            thinking={msg.metadata.thinking}
                            thinkingMs={msg.metadata.thinking_ms}
                          />
                        )}

                        {/* ChatGPT-style Inline Visual Picture Gallery */}
                        {msg.metadata?.web_images && msg.metadata.web_images.length > 0 && (
                          <InlineImageGallery images={msg.metadata.web_images} />
                        )}

                        {/* Live Web Search Citations (ChatGPT Search style) */}
                        {msg.metadata?.web_sources && msg.metadata.web_sources.length > 0 && (
                          <div className="mb-3 flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400 mr-1">
                              <Globe className="h-3.5 w-3.5" /> Web sources:
                            </span>
                            {msg.metadata.web_sources.slice(0, 4).map((ws, idx) => (
                              <a
                                key={`${ws.url}-${idx}`}
                                href={ws.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex max-w-[200px] items-center gap-1 truncate rounded-full border border-[#e5e7eb] dark:border-white/12 bg-white dark:bg-[#171921] px-2.5 py-0.5 text-[11px] font-medium text-[#374151] dark:text-[#d1d5db] hover:border-sky-500 hover:text-sky-600 transition"
                              >
                                <span className="truncate">{ws.title}</span>
                              </a>
                            ))}
                          </div>
                        )}

                        {/* Document RAG Citations Banner */}
                        {msg.metadata?.sources && msg.metadata.sources.length > 0 && (
                          <div className="mb-3 rounded-2xl border border-[#5b5ce6]/25 bg-[#5b5ce6]/6 px-3.5 py-2.5 text-xs">
                            <p className="flex items-center gap-1.5 font-semibold text-[#5b5ce6]">
                              <BookOpen className="h-3.5 w-3.5" />
                              <span>Grounded in Local Documents</span>
                            </p>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {msg.metadata.sources.map((src, idx) => (
                                <span
                                  key={`${src.file_id}-${idx}`}
                                  className="inline-flex items-center gap-1 rounded-full bg-white dark:bg-[#141519] px-2.5 py-0.5 text-[11px] border border-[#e5e7eb] dark:border-white/10"
                                >
                                  <FileText className="h-3 w-3 text-[#5b5ce6]" />
                                  {src.filename} (chunk {src.chunk_index})
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {msg.metadata?.memories && msg.metadata.memories.length > 0 && (
                          <div className="mb-2.5 inline-flex items-center gap-1.5 rounded-full bg-[#ececf1] dark:bg-white/6 px-2.5 py-0.5 text-[11px] text-[#5a5f6d] dark:text-[#a1a7b5]">
                            <Brain className="h-3 w-3 text-[#5b5ce6]" />
                            <span>
                              Updated context with {msg.metadata.memories.length} memory item(s)
                            </span>
                          </div>
                        )}

                        <MarkdownRenderer content={msg.content} />

                        {/* Inline ChatGPT-style Image / Video Artifact */}
                        {msg.metadata?.media && (
                          <InlineMediaCard
                            media={msg.metadata.media}
                            onAnimateInChat={(filename, p) =>
                              void handleSend(`Animate this scene: ${p}`, "video", [filename])
                            }
                          />
                        )}

                        {/* Inline ChatGPT Canvas-style Runnable / Previewable Code */}
                        {msg.metadata?.code_canvas && (
                          <InlineCodeCanvas
                            canvas={msg.metadata.code_canvas}
                            onOpenCodeStudio={() => onNavigate("code")}
                          />
                        )}

                        {/* Clean Minimal ChatGPT Action Row */}
                        <div className="mt-2.5 flex flex-wrap items-center gap-1 text-[#6e6e80] dark:text-[#9ca3af]">
                          <button
                            type="button"
                            onClick={async () => {
                              await navigator.clipboard.writeText(msg.content);
                              setCopiedId(msg.id);
                              setTimeout(() => setCopiedId(null), 1600);
                            }}
                            title="Copy"
                            className="inline-flex items-center gap-1 rounded-lg p-1.5 hover:bg-[#ececf1] dark:hover:bg-white/8 hover:text-[#0d0d0d] dark:hover:text-white transition cursor-pointer"
                          >
                            {copiedId === msg.id ? (
                              <Check className="h-4 w-4 text-emerald-500" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRegenerate()}
                            title="Regenerate response"
                            className="rounded-lg p-1.5 hover:bg-[#ececf1] dark:hover:bg-white/8 hover:text-[#0d0d0d] dark:hover:text-white transition cursor-pointer"
                          >
                            <RefreshCw className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleContinue()}
                            title="Continue generating"
                            className="rounded-lg p-1.5 hover:bg-[#ececf1] dark:hover:bg-white/8 hover:text-[#0d0d0d] dark:hover:text-white transition cursor-pointer"
                          >
                            <Play className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteMessage(msg.id)}
                            title="Delete message"
                            className="rounded-lg p-1.5 hover:bg-red-500/10 hover:text-red-500 transition cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                          <span className="ml-2 text-[11px] font-mono text-[#8b91a0]">
                            {msg.model_name || ""}
                            {msg.metadata?.tokens_per_second
                              ? ` • ${msg.metadata.tokens_per_second} tok/s`
                              : ""}
                          </span>
                        </div>
                      </>
                    )}

                    {/* User message inline actions */}
                    {msg.role === "user" && editingId !== msg.id && (
                      <div className="mt-1.5 flex justify-end gap-2 opacity-0 transition group-hover:opacity-100 text-[11px] text-[#5a5f6d] dark:text-[#a1a7b5]">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(msg.id);
                            setEditingText(msg.content);
                          }}
                          className="inline-flex items-center gap-1 hover:text-[#0d0d0d] dark:hover:text-white cursor-pointer"
                        >
                          <Edit3 className="h-3 w-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteMessage(msg.id)}
                          className="inline-flex items-center gap-1 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {/* Active ChatGPT-style Streaming Response */}
              {streaming && (
                <div className="flex items-start gap-4">
                  <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#5b5ce6]/30 bg-white dark:bg-[#1b1d23] p-1.5">
                    <ZoonieLogo variant="mark" className="h-4 w-auto animate-pulse" />
                  </div>
                  <div className="min-w-0 flex-1 pt-0.5">
                    {streamingThinking && (
                      <ThinkingDrawer
                        thinking={streamingThinking}
                        thinkingMs={streamingThinkingMs}
                        isLive={!streamingContent}
                      />
                    )}
                    {streamingWebImages.length > 0 && (
                      <InlineImageGallery images={streamingWebImages} />
                    )}
                    {streamingWebSources.length > 0 && (
                      <div className="mb-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-sky-600 dark:text-sky-400">
                        <Globe className="h-3.5 w-3.5" />
                        <span>Found {streamingWebSources.length} web sources</span>
                      </div>
                    )}
                    {streamingSources.length > 0 && (
                      <div className="mb-3 rounded-xl border border-[#5b5ce6]/25 bg-[#5b5ce6]/6 px-3 py-2 text-xs">
                        <span className="font-semibold text-[#5b5ce6]">
                          Retrieved {streamingSources.length} local document chunk(s)
                        </span>
                      </div>
                    )}
                    {streamingContent ? (
                      <div>
                        <MarkdownRenderer content={streamingContent} />
                        <span
                          aria-hidden="true"
                          className="mt-1 inline-block h-3.5 w-3.5 rounded-full bg-[#0d0d0d] dark:bg-white animate-zoonie-dot"
                        />
                      </div>
                    ) : !streamingThinking ? (
                      <div className="flex items-center gap-2.5 py-1 text-sm text-[#5a5f6d] dark:text-[#a1a7b5]">
                        <span className="inline-block h-3 w-3 rounded-full bg-[#0d0d0d] dark:bg-white animate-zoonie-dot" />
                        <span>{statusText || "Thinking..."}</span>
                      </div>
                    ) : null}
                    <div className="mt-3 flex items-center gap-3 text-[11px] text-[#8b91a0]">
                      {liveTokens > 0 && <span>{liveTokens} tokens</span>}
                      <button
                        type="button"
                        onClick={handleStop}
                        className="inline-flex items-center gap-1 rounded-full border border-[#e5e7eb] dark:border-white/15 px-3 py-1 font-medium text-[#0d0d0d] dark:text-white hover:bg-[#ececf1] dark:hover:bg-white/8 cursor-pointer"
                      >
                        <Square className="h-2.5 w-2.5 fill-current" />
                        <span>Stop</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {chatError && (
            <div className="rounded-2xl border border-red-500/30 bg-red-500/8 p-4 text-xs text-red-700 dark:text-red-300 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">{chatError.text}</p>
                  {(chatError.code === "NO_LOCAL_MODEL" || chatError.code === "OLLAMA_OFFLINE") && (
                    <button
                      type="button"
                      onClick={() => onNavigate("models")}
                      className="mt-2 rounded-lg bg-[#111217] dark:bg-white px-3 py-1 text-xs font-medium text-white dark:text-[#111217] cursor-pointer"
                    >
                      Go to Model Manager
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChatError(null)}
                className="opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Floating Elevated ChatGPT-style Composer with Bottom Model Picker + Upward Tasks Menu */}
      <div className="relative shrink-0 z-10 px-3 pt-2 pb-[max(0.85rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-5 bg-gradient-to-t from-[#f8f9fc] via-[#f8f9fc] to-transparent dark:from-[#0f1015] dark:via-[#0f1015]">
        <div className="mx-auto max-w-3xl">
          {/* Attached document chips */}
          {attachedFiles.length > 0 && (
            <div className="mb-2.5 flex flex-wrap gap-2">
              {attachedFiles.map((f) => (
                <span
                  key={f.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#5b5ce6]/30 bg-[#5b5ce6]/8 px-3 py-1 text-xs font-medium text-[#111217] dark:text-[#f3f4f6]"
                >
                  <FileText className="h-3.5 w-3.5 text-[#5b5ce6]" />
                  <span className="max-w-[180px] truncate">{f.filename}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachedFiles((prev) => prev.filter((item) => item.id !== f.id))
                    }
                    className="rounded-full p-0.5 hover:bg-black/10 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="rounded-[26px] border border-[#e5e7eb] dark:border-white/12 bg-white dark:bg-[#171921] p-3 shadow-[0_8px_30px_rgba(17,18,23,0.06)] dark:shadow-[0_10px_30px_rgba(0,0,0,0.4)] focus-within:border-[#5b5ce6] focus-within:ring-2 focus-within:ring-[#5b5ce6]/12 transition">
            {/* Active ChatGPT-style Inline Tool Mode Indicator */}
            {chatMode !== "auto" && (
              <div className="mb-2 flex items-center gap-2 px-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    chatMode === "image"
                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                      : chatMode === "video"
                        ? "bg-purple-500/12 text-purple-700 dark:text-purple-300"
                        : "bg-[#5b5ce6]/12 text-[#5b5ce6]"
                  }`}
                >
                  {chatMode === "image" && <ImageIcon className="h-3 w-3" />}
                  {chatMode === "video" && <Film className="h-3 w-3" />}
                  {chatMode === "code" && <Code2 className="h-3 w-3" />}
                  <span>
                    {chatMode === "image"
                      ? "Create Image"
                      : chatMode === "video"
                        ? "Create Video"
                        : "Code Canvas"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setChatMode("auto")}
                    aria-label="Exit tool mode"
                    className="ml-0.5 rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              </div>
            )}

            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                chatMode === "image"
                  ? "Describe an image to create locally right in chat..."
                  : chatMode === "video"
                    ? "Describe a video scene to direct & render right in chat..."
                    : chatMode === "code"
                      ? "Describe an app or script to code, preview & run inline..."
                      : "Ask ZOONIE anything — select a model or Tasks ↑ below..."
              }
              className="max-h-40 min-h-[40px] w-full resize-none bg-transparent px-2.5 py-1.5 text-sm text-[#111217] dark:text-[#f3f4f6] placeholder:text-[#8b91a0] outline-none"
            />

            <div className="mt-2 flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.csv,.xlsx,.md,.json,.py,.ts,.js"
                  className="hidden"
                  onChange={(e) => {
                    void handleFileUpload(e.target.files);
                    e.target.value = "";
                  }}
                />
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    void handleFileUpload(e.target.files);
                    e.target.value = "";
                  }}
                />

                {/* Bottom Model Selection Bar right inside Chat Composer (opens upward) */}
                {modelsLoaded ? (
                  <ModelPicker
                    activeModel={activeModel}
                    profiles={profiles}
                    installedModels={installedModels}
                    availableCatalog={availableCatalog}
                    onSelect={onChangeModel}
                    placement="up"
                  />
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e7eb] dark:border-white/12 px-3 py-1.5 text-[11px] text-[#8b91a0]">
                    <Loader2 className="h-3 w-3 animate-spin text-[#5b5ce6]" /> Models...
                  </span>
                )}

                {/* Upward Arrow "Tasks ↑" Menu holding Code, Create Image, Create Video & more */}
                <div ref={tasksMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setTasksOpen((o) => !o)}
                    aria-label="Open Tasks menu"
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-semibold transition cursor-pointer ${
                      tasksOpen || chatMode !== "auto"
                        ? "border-[#5b5ce6] bg-[#5b5ce6]/12 text-[#5b5ce6]"
                        : "border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] text-[#111217] dark:text-[#f3f4f6] hover:border-[#5b5ce6]/60"
                    }`}
                  >
                    <ChevronUp
                      className={`h-3.5 w-3.5 transition-transform ${
                        tasksOpen ? "rotate-180" : ""
                      }`}
                    />
                    <span>
                      {chatMode === "code"
                        ? "Task: Code"
                        : chatMode === "image"
                          ? "Task: Image"
                          : chatMode === "video"
                            ? "Task: Video"
                            : "Tasks"}
                    </span>
                  </button>

                  {tasksOpen && (
                    <div className="absolute bottom-11 left-0 z-50 w-[275px] overflow-hidden rounded-2xl border border-[#e5e7eb] dark:border-white/12 bg-white dark:bg-[#15171e] p-1.5 shadow-[0_20px_50px_rgba(17,18,23,0.18)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.65)] animate-zoonie-enter">
                      <p className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-[#8b91a0]">
                        Select Offline Task
                      </p>

                      <button
                        type="button"
                        onClick={() => {
                          setChatMode("code");
                          onChangeModel("zoonie:coder");
                          setTasksOpen(false);
                          textareaRef.current?.focus();
                        }}
                        className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[#f3f4f6] dark:hover:bg-white/6 transition cursor-pointer"
                      >
                        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#5b5ce6]/12 text-[#5b5ce6]">
                          <Code2 className="h-3.5 w-3.5" />
                        </div>
                        <div>
                          <p className="text-xs font-semibold">Code (OpenCode Canvas)</p>
                          <p className="text-[11px] text-[#5a5f6d] dark:text-[#9ca3af]">
                            Write, live preview &amp; run apps inline
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setChatMode("image");
                          onChangeModel("zoonie:image");
                          setTasksOpen(false);
                          textareaRef.current?.focus();
                        }}
                        className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[#f3f4f6] dark:hover:bg-white/6 transition cursor-pointer"
                      >
                        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                          <ImageIcon className="h-3.5 w-3.5" />
                        </div>
                        <div>
                          <p className="text-xs font-semibold">Create Image</p>
                          <p className="text-[11px] text-[#5a5f6d] dark:text-[#9ca3af]">
                            Generate free local images inline
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setChatMode("video");
                          onChangeModel("zoonie:video");
                          setTasksOpen(false);
                          textareaRef.current?.focus();
                        }}
                        className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[#f3f4f6] dark:hover:bg-white/6 transition cursor-pointer"
                      >
                        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-purple-500/12 text-purple-600 dark:text-purple-400">
                          <Film className="h-3.5 w-3.5" />
                        </div>
                        <div>
                          <p className="text-xs font-semibold">Create Video</p>
                          <p className="text-[11px] text-[#5a5f6d] dark:text-[#9ca3af]">
                            Direct AI storyboard &amp; motion video
                          </p>
                        </div>
                      </button>

                      <div className="my-1 h-px bg-[#e5e7eb]/70 dark:bg-white/8" />

                      <button
                        type="button"
                        onClick={() => {
                          setChatMode("auto");
                          onChangeModel("zoonie:reasoner");
                          setTasksOpen(false);
                          textareaRef.current?.focus();
                        }}
                        className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[#f3f4f6] dark:hover:bg-white/6 transition cursor-pointer"
                      >
                        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/12 text-amber-600 dark:text-amber-400">
                          <Brain className="h-3.5 w-3.5" />
                        </div>
                        <div>
                          <p className="text-xs font-semibold">Deep Reasoning</p>
                          <p className="text-[11px] text-[#5a5f6d] dark:text-[#9ca3af]">
                            Step-by-step math &amp; logic offline
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setTasksOpen(false);
                          imageInputRef.current?.click();
                        }}
                        className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[#f3f4f6] dark:hover:bg-white/6 transition cursor-pointer"
                      >
                        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-500/12 text-sky-600 dark:text-sky-400">
                          <Eye className="h-3.5 w-3.5" />
                        </div>
                        <div>
                          <p className="text-xs font-semibold">Vision / Analyze Image</p>
                          <p className="text-[11px] text-[#5a5f6d] dark:text-[#9ca3af]">
                            Upload photo for offline Vision LLM
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setTasksOpen(false);
                          fileInputRef.current?.click();
                        }}
                        className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[#f3f4f6] dark:hover:bg-white/6 transition cursor-pointer"
                      >
                        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-500/12 text-teal-600 dark:text-teal-400">
                          <BookOpen className="h-3.5 w-3.5" />
                        </div>
                        <div>
                          <p className="text-xs font-semibold">Document Q&amp;A (RAG)</p>
                          <p className="text-[11px] text-[#5a5f6d] dark:text-[#9ca3af]">
                            Attach PDF, DOCX, CSV or TXT
                          </p>
                        </div>
                      </button>
                    </div>
                  )}
                </div>

                {/* ChatGPT-style Web Assist / Offline Toggle Pill */}
                <button
                  type="button"
                  onClick={() => setWebEnabled((w) => !w)}
                  title={
                    webEnabled
                      ? "Web Assist ON: uses internet when available for fresh answers & FLUX images (auto-falls back offline)"
                      : "Strict Offline Mode: 100% local models only"
                  }
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-semibold transition cursor-pointer ${
                    webEnabled
                      ? "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/15"
                      : "border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] text-[#5a5f6d] dark:text-[#9ca3af] hover:border-[#5b5ce6]/60"
                  }`}
                >
                  {webEnabled ? (
                    <>
                      <Globe className="h-3.5 w-3.5" />
                      <span>Web</span>
                    </>
                  ) : (
                    <>
                      <WifiOff className="h-3.5 w-3.5" />
                      <span>Offline</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  title="Attach document (PDF, DOCX, TXT, CSV, XLSX, MD)"
                  className="rounded-full p-2 text-[#5a5f6d] dark:text-[#a1a7b5] hover:bg-[#f3f4f6] dark:hover:bg-white/8 hover:text-[#111217] dark:hover:text-white transition cursor-pointer"
                >
                  {uploading ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#5b5ce6]" />
                  ) : (
                    <Paperclip className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleMic()}
                  title={recording ? "Stop recording" : "Local voice dictation"}
                  className={`rounded-full p-2 transition cursor-pointer ${
                    recording
                      ? "bg-red-500/15 text-red-500 animate-pulse"
                      : "text-[#5a5f6d] dark:text-[#a1a7b5] hover:bg-[#f3f4f6] dark:hover:bg-white/8"
                  }`}
                >
                  {recording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
              </div>

              <div className="flex items-center gap-2">
                {streaming ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    aria-label="Stop generation"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-red-500 text-white hover:bg-red-600 transition cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                  </button>
                ) : input.trim() ? (
                  <button
                    type="button"
                    onClick={() => void handleSend()}
                    aria-label="Send message"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-[#111217] dark:bg-white text-white dark:text-[#111217] transition hover:opacity-90 cursor-pointer"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate("voice")}
                    aria-label="Open ZOONIE Live Voice Agent"
                    title="ZOONIE Live Voice Agent (speak & perform PC tasks)"
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#111217] dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-[#111217] transition hover:opacity-90 cursor-pointer"
                  >
                    <AudioLines className="h-4 w-4" />
                    <span>Voice</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
