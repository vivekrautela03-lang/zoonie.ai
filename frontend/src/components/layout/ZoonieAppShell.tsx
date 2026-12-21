"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  Archive,
  BookOpen,
  Brain,
  Code2,
  Cpu,
  Download,
  Edit2,
  Film,
  FlaskConical,
  FolderKanban,
  Image as ImageIcon,
  LogOut,
  Menu,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  Pin,
  Search,
  Settings,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { ZoonieLogo } from "@/components/ZoonieLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ChatWorkspace } from "@/components/chat/ChatWorkspace";
import { CodeStudioWorkspace } from "@/components/code/CodeStudioWorkspace";
import { ImageStudioWorkspace } from "@/components/media/ImageStudioWorkspace";
import { VideoStudioWorkspace } from "@/components/media/VideoStudioWorkspace";
import { ProjectsWorkspace } from "@/components/projects/ProjectsWorkspace";
import { LibraryWorkspace } from "@/components/library/LibraryWorkspace";
import { ModelManagerWorkspace } from "@/components/models/ModelManagerWorkspace";
import { PlaygroundWorkspace } from "@/components/playground/PlaygroundWorkspace";
import { MemoryCentreWorkspace } from "@/components/memory/MemoryCentreWorkspace";
import { VoiceAssistantWorkspace } from "@/components/voice/VoiceAssistantWorkspace";
import { AIToolsWorkspace } from "@/components/tools/AIToolsWorkspace";
import { SystemDashboardWorkspace } from "@/components/dashboard/SystemDashboardWorkspace";
import { SettingsWorkspace } from "@/components/settings/SettingsWorkspace";
import { apiFetch, isLocalBackend } from "@/lib/api";
import {
  deleteOfflineConversation,
  getOfflineMessages,
  listOfflineConversations,
  saveOfflineConversation,
} from "@/lib/offlineStore";
import { useAuth } from "@/stores/AuthContext";
import type {
  ActiveSection,
  CatalogModel,
  ChatMessage,
  ConversationItem,
  InstalledModel,
  LibraryFileItem,
  ModelPreferences,
  ReadyProfile,
} from "@/lib/types";

const BUCKET_ORDER = ["Today", "Yesterday", "Previous 7 days", "Previous 30 days", "Older"];

const NAV_GROUPS: Array<{
  title: string;
  items: Array<{
    id: ActiveSection;
    label: string;
    badge?: string;
    desktopOnly?: boolean;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}> = [
  {
    title: "Studios",
    items: [
      { id: "chat", label: "Chat", icon: MessageSquare },
      { id: "code", label: "Code Studio", badge: "Agent", desktopOnly: true, icon: Code2 },
      { id: "images", label: "Image Studio", badge: "Free", desktopOnly: true, icon: ImageIcon },
      { id: "videos", label: "Video Studio", badge: "Free", desktopOnly: true, icon: Film },
    ],
  },
  {
    title: "Workspace",
    items: [
      { id: "projects", label: "Projects", icon: FolderKanban },
      { id: "library", label: "Library (RAG)", icon: BookOpen },
      { id: "tools", label: "AI Tools", icon: Wrench },
      { id: "voice", label: "Voice Agent", badge: "Live", icon: Mic },
    ],
  },
  {
    title: "Local AI System",
    items: [
      { id: "models", label: "Models", icon: Cpu },
      { id: "playground", label: "Playground", icon: FlaskConical },
      { id: "memory", label: "Memory", icon: Brain },
      { id: "dashboard", label: "Dashboard", icon: Activity },
      { id: "settings", label: "Settings", icon: Settings },
    ],
  },
];

export function ZoonieAppShell() {
  const router = useRouter();
  const { user, logout } = useAuth();

  const [section, setSection] = useState<ActiveSection>("chat");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isInstalledApp, setIsInstalledApp] = useState(false);
  const touchStartXRef = React.useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const ua = navigator.userAgent || "";
    const standalone =
      ua.includes("ZOONIE-Android") ||
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone) ||
      Boolean((window as Window & { zoonieDesktop?: unknown }).zoonieDesktop);
    setIsInstalledApp(standalone);
  }, []);

  // Conversations & active chat
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [activeConversation, setActiveConversation] = useState<ConversationItem | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [preAttachedFile, setPreAttachedFile] = useState<LibraryFileItem | null>(null);
  const [videoSeedImage, setVideoSeedImage] = useState<string | null>(null);

  // Models & Ollama status
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [profiles, setProfiles] = useState<ReadyProfile[]>([]);
  const [runtime, setRuntime] = useState<{ running: boolean; version: string | null; url: string; error?: string }>({
    running: false,
    version: null,
    url: "http://127.0.0.1:11434",
  });
  const [installedModels, setInstalledModels] = useState<InstalledModel[]>([]);
  const [availableCatalog, setAvailableCatalog] = useState<CatalogModel[]>([]);
  const [modelPrefs, setModelPrefs] = useState<ModelPreferences>({
    default_model: null,
    embedding_model: null,
    temperature: 0.7,
    top_p: 0.9,
    max_tokens: 2048,
    context_length: 8192,
    system_prompt: "",
  });
  const [activeModel, setActiveModel] = useState("");

  const loadConversations = useCallback(async () => {
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set("q", searchQuery.trim());
    if (showArchived) params.set("archived", "true");
    try {
      const res = await apiFetch<{ conversations: ConversationItem[] }>(
        `/api/conversations?${params.toString()}`
      );
      if (!isLocalBackend()) {
        // Merge with persistent browser storage so Vercel serverless cold starts never erase chat history!
        const local = listOfflineConversations().filter((c) => {
          if (showArchived ? !c.is_archived : c.is_archived) return false;
          if (searchQuery.trim() && !c.title.toLowerCase().includes(searchQuery.trim().toLowerCase())) return false;
          return true;
        });
        const merged = new Map<string, ConversationItem>();
        for (const c of local) merged.set(c.id, c);
        for (const c of res.conversations) merged.set(c.id, c);
        const sorted = Array.from(merged.values()).sort(
          (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
        );
        setConversations(sorted);
        return;
      }
      setConversations(res.conversations);
    } catch {
      if (!isLocalBackend()) {
        setConversations(listOfflineConversations());
      }
    }
  }, [searchQuery, showArchived]);

  const loadModels = useCallback(async () => {
    const res = await apiFetch<{
      runtime: { running: boolean; version: string | null; url: string; error?: string };
      profiles: ReadyProfile[];
      installed: InstalledModel[];
      available: CatalogModel[];
      preferences: ModelPreferences;
    }>("/api/models");
    setRuntime(res.runtime);
    setProfiles(res.profiles || []);
    setInstalledModels(res.installed);
    setAvailableCatalog(res.available);
    setModelPrefs(res.preferences);
    setActiveModel((prev) => prev || "zoonie:auto");
    setModelsLoaded(true);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const enforceMobileChatOnly = () => {
      if (mq.matches && (section === "code" || section === "images" || section === "videos")) {
        setSection("chat");
      }
    };
    enforceMobileChatOnly();
    mq.addEventListener("change", enforceMobileChatOnly);
    return () => mq.removeEventListener("change", enforceMobileChatOnly);
  }, [section]);

  useEffect(() => {
    if (!user) return;
    void loadConversations();
    void loadModels();
  }, [user, loadConversations, loadModels]);

  const selectConversation = async (id: string) => {
    try {
      const res = await apiFetch<{ conversation: ConversationItem; messages: ChatMessage[] }>(
        `/api/conversations/${id}`
      );
      const localMsgs = !isLocalBackend() ? getOfflineMessages(id) : [];
      const chosenMsgs = res.messages.length >= localMsgs.length ? res.messages : localMsgs;
      setActiveConversation(res.conversation);
      setMessages(chosenMsgs);
      if (res.conversation.model_name) setActiveModel(res.conversation.model_name);
    } catch {
      if (!isLocalBackend()) {
        const localConv = listOfflineConversations().find((c) => c.id === id);
        if (localConv) {
          setActiveConversation(localConv);
          setMessages(getOfflineMessages(id));
        }
      }
    }
    setSection("chat");
    setSidebarOpen(false);
  };

  const handleNewChat = async (projectId?: string) => {
    if (projectId) {
      const res = await apiFetch<{ conversation: ConversationItem }>("/api/conversations", {
        method: "POST",
        body: JSON.stringify({
          title: "New chat",
          project_id: projectId,
          model_name: activeModel || undefined,
        }),
      });
      setActiveConversation(res.conversation);
      setMessages([]);
      setSection("chat");
      await loadConversations();
      return;
    }
    setActiveConversation(null);
    setMessages([]);
    setSection("chat");
    setSidebarOpen(false);
  };

  const ensureConversation = async (initialTitle?: string): Promise<ConversationItem> => {
    const res = await apiFetch<{ conversation: ConversationItem }>("/api/conversations", {
      method: "POST",
      body: JSON.stringify({
        title: initialTitle || "New chat",
        model_name: activeModel || undefined,
      }),
    });
    if (!isLocalBackend()) {
      saveOfflineConversation(res.conversation);
    }
    setActiveConversation(res.conversation);
    await loadConversations();
    return res.conversation;
  };

  const handleTogglePin = async (c: ConversationItem) => {
    await apiFetch(`/api/conversations/${c.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_pinned: !c.is_pinned }),
    });
    await loadConversations();
  };

  const handleToggleArchive = async (c: ConversationItem) => {
    await apiFetch(`/api/conversations/${c.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_archived: !c.is_archived }),
    });
    if (activeConversation?.id === c.id) {
      setActiveConversation(null);
      setMessages([]);
    }
    await loadConversations();
  };

  const handleRenameConversation = async (id: string) => {
    if (!renameText.trim()) return;
    const res = await apiFetch<{ conversation: ConversationItem }>(`/api/conversations/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ title: renameText.trim() }),
    });
    if (activeConversation?.id === id) setActiveConversation(res.conversation);
    setRenamingId(null);
    await loadConversations();
  };

  const handleDeleteConversation = async (id: string) => {
    await apiFetch(`/api/conversations/${id}`, { method: "DELETE" }).catch(() => {});
    if (!isLocalBackend()) {
      deleteOfflineConversation(id);
    }
    if (activeConversation?.id === id) {
      setActiveConversation(null);
      setMessages([]);
    }
    await loadConversations();
  };

  const pinnedConvs = conversations.filter((c) => c.is_pinned);
  const unpinnedConvs = conversations.filter((c) => !c.is_pinned);

  const renderConvItem = (c: ConversationItem) => (
    <div
      key={c.id}
      onClick={() => void selectConversation(c.id)}
      className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-1.5 text-xs transition cursor-pointer ${
        section === "chat" && activeConversation?.id === c.id
          ? "bg-[#5b5ce6]/12 font-semibold text-[#5b5ce6]"
          : "text-[#374151] dark:text-[#d1d5db] hover:bg-[#f3f4f6] dark:hover:bg-white/6"
      }`}
    >
      {renamingId === c.id ? (
        <input
          autoFocus
          value={renameText}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setRenameText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void handleRenameConversation(c.id);
            if (e.key === "Escape") setRenamingId(null);
          }}
          onBlur={() => void handleRenameConversation(c.id)}
          className="w-full rounded bg-white dark:bg-[#0f1015] px-1.5 py-0.5 text-xs outline-none border border-[#5b5ce6]"
        />
      ) : (
        <span className="truncate flex-1">{c.title}</span>
      )}

      <div
        className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          title={c.is_pinned ? "Unpin" : "Pin"}
          onClick={() => void handleTogglePin(c)}
          className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
        >
          <Pin className={`h-3 w-3 ${c.is_pinned ? "text-[#5b5ce6] fill-current" : ""}`} />
        </button>
        <button
          type="button"
          title="Rename"
          onClick={() => {
            setRenamingId(c.id);
            setRenameText(c.title);
          }}
          className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
        >
          <Edit2 className="h-3 w-3" />
        </button>
        <button
          type="button"
          title={c.is_archived ? "Unarchive" : "Archive"}
          onClick={() => void handleToggleArchive(c)}
          className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
        >
          <Archive className="h-3 w-3" />
        </button>
        <button
          type="button"
          title="Delete"
          onClick={() => void handleDeleteConversation(c.id)}
          className="rounded p-1 hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-[#f8f9fc] dark:bg-[#0f1015] text-[#111217] dark:text-[#f3f4f6]">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px] md:hidden"
        />
      )}

      {/* LEFT SIDEBAR (Visible permanently on md+ >= 768px) */}
      <aside
        onTouchStart={(e) => {
          touchStartXRef.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartXRef.current !== null) {
            const dx = (e.changedTouches[0]?.clientX ?? touchStartXRef.current) - touchStartXRef.current;
            if (dx < -50) setSidebarOpen(false);
            touchStartXRef.current = null;
          }
        }}
        className={`fixed inset-y-0 left-0 z-50 flex w-[272px] shrink-0 flex-col border-r border-[#e5e7eb]/90 dark:border-white/8 bg-white dark:bg-[#13151c] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:pt-0 md:pb-0 transition-transform duration-200 md:static md:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Brand + New Chat */}
        <div className="p-3.5 space-y-2.5 border-b border-[#e5e7eb]/70 dark:border-white/8">
          <div className="flex items-center justify-between px-1">
            <button
              type="button"
              onClick={() => void handleNewChat()}
              className="flex items-center gap-2.5 cursor-pointer group"
            >
              <ZoonieLogo
                variant="mark"
                className="h-6 w-auto transition-transform group-hover:scale-105"
              />
              <span className="text-sm font-bold tracking-[0.2em]">ZOONIE</span>
            </button>
            <button
              type="button"
              aria-label="Close menu"
              title="Close menu"
              onClick={(e) => {
                e.stopPropagation();
                setSidebarOpen(false);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#f3f4f6] dark:bg-white/10 text-[#111217] dark:text-white active:scale-95 transition md:hidden cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleNewChat()}
            className="flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-[#111217] dark:bg-white text-xs font-semibold text-white dark:text-[#111217] shadow-xs hover:opacity-90 transition cursor-pointer"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>New Chat</span>
          </button>

          {/* Search History */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8b91a0]" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search chats..."
                className="h-8 w-full rounded-xl border border-[#e5e7eb] dark:border-white/10 bg-[#f8f9fc] dark:bg-[#0f1015] pl-8 pr-2.5 text-xs outline-none focus:border-[#5b5ce6]"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowArchived((a) => !a)}
              title={showArchived ? "Showing archived chats" : "View archived chats"}
              className={`flex h-8 w-8 items-center justify-center rounded-xl border text-xs cursor-pointer ${
                showArchived
                  ? "border-[#5b5ce6] bg-[#5b5ce6]/10 text-[#5b5ce6]"
                  : "border-[#e5e7eb] dark:border-white/10 text-[#8b91a0]"
              }`}
            >
              <Archive className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Scrollable Nav + Chat History */}
        <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-0.5">
              <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-[#8b91a0]">
                {group.title === "Studios" ? (
                  <>
                    <span className="md:hidden">Chat</span>
                    <span className="hidden md:inline">Studios</span>
                  </>
                ) : (
                  group.title
                )}
              </p>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setSidebarOpen(false);
                  }}
                  className={`${item.desktopOnly ? "hidden md:flex" : "flex"} w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                    section === item.id
                      ? "bg-[#5b5ce6]/12 text-[#5b5ce6] font-semibold"
                      : "text-[#4b5563] dark:text-[#9ca3af] hover:bg-[#f3f4f6] dark:hover:bg-white/6 hover:text-[#111217] dark:hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <item.icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge && (
                    <span className="rounded-full bg-[#5b5ce6]/12 px-1.5 py-0.5 text-[9px] font-semibold text-[#5b5ce6]">
                      {item.badge}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ))}

          {/* Divider before Chat History */}
          <div className="border-t border-[#e5e7eb]/70 dark:border-white/8 pt-3 space-y-3">
            {pinnedConvs.length > 0 && (
              <div>
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-[#8b91a0]">
                  Pinned
                </p>
                <div className="space-y-0.5">{pinnedConvs.map(renderConvItem)}</div>
              </div>
            )}

            {BUCKET_ORDER.map((bucket) => {
              const list = unpinnedConvs.filter((c) => c.date_bucket === bucket);
              if (!list.length) return null;
              return (
                <div key={bucket}>
                  <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-[#8b91a0]">
                    {bucket}
                  </p>
                  <div className="space-y-0.5">{list.map(renderConvItem)}</div>
                </div>
              );
            })}

            {conversations.length === 0 && (
              <p className="px-2.5 text-[11px] text-[#8b91a0]">
                {showArchived ? "No archived chats." : "Recent chats appear here."}
              </p>
            )}
          </div>
        </div>

        {/* Get the App link (hidden automatically once running inside the installed Android/iOS/Desktop app!) */}
        <div className="border-t border-[#e5e7eb]/80 dark:border-white/8 bg-[#fafafb] dark:bg-[#111319]">
          {!isInstalledApp && (
            <Link
              href="/download"
              className="flex items-center justify-between px-3.5 py-2 text-[11.5px] font-medium text-[#5a5f6d] dark:text-[#a1a7b5] hover:bg-[#f3f4f6] dark:hover:bg-white/6 hover:text-[#111217] dark:hover:text-white transition border-b border-[#e5e7eb]/60 dark:border-white/6"
            >
              <span className="inline-flex items-center gap-2">
                <Download className="h-3.5 w-3.5" />
                <span>Download App</span>
              </span>
              <span className="text-[10px] opacity-65">Desktop &amp; Mobile</span>
            </Link>
          )}
          <div className="p-3 flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#5b5ce6] text-xs font-bold text-white uppercase shadow-xs">
              {(user?.full_name || "Z").slice(0, 1)}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold">{user?.full_name || "User"}</p>
              <p className="truncate text-[10px] text-[#8b91a0]">
                {user?.is_guest ? "Offline Guest" : `@${user?.username}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <ThemeToggle className="!px-2 !py-1" />
            <button
              type="button"
              onClick={async () => {
                await logout();
                router.push("/login");
              }}
              title="Log out"
              className="rounded-lg p-1.5 text-[#8b91a0] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
          </div>
        </div>
      </aside>

      {/* MAIN CONTENT VIEWPORT */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* Single Clean ChatGPT-Style Mobile Header ONLY when < md (with safe-area notch clearance) */}
        <header className="shrink-0 z-20 flex items-center justify-between gap-2 border-b border-[#e5e7eb]/80 dark:border-white/10 bg-white/95 dark:bg-[#13151c]/95 backdrop-blur-md px-3 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] md:hidden">
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setSidebarOpen(true)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#111217] dark:text-[#f3f4f6] hover:bg-[#f3f4f6] dark:hover:bg-white/8 cursor-pointer"
          >
            <Menu className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => setSection("chat")}
            className="flex min-w-0 items-center gap-1.5 rounded-full px-2.5 py-1 hover:bg-[#f3f4f6] dark:hover:bg-white/6 transition cursor-pointer"
          >
            <ZoonieLogo variant="mark" className="h-4 w-auto shrink-0" />
            <span className="truncate text-xs font-bold tracking-[0.16em]">
              {section === "chat"
                ? "ZOONIE"
                : section.charAt(0).toUpperCase() + section.slice(1)}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label="New chat"
              title="New chat"
              onClick={() => void handleNewChat()}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-[#111217] dark:text-[#f3f4f6] hover:bg-[#f3f4f6] dark:hover:bg-white/8 cursor-pointer"
            >
              <MessageSquarePlus className="h-4.5 w-4.5" />
            </button>
            <ThemeToggle className="!h-9 !w-9 !px-0 !justify-center [&>span]:hidden" />
          </div>
        </header>

        <div className="flex-1 min-h-0 overflow-hidden">
          {section === "chat" && (
            <ChatWorkspace
              conversation={activeConversation}
              messages={messages}
              profiles={profiles}
              installedModels={installedModels}
              availableCatalog={availableCatalog}
              ollamaRunning={runtime.running}
              modelsLoaded={modelsLoaded}
              activeModel={activeModel}
              onChangeModel={(m) => setActiveModel(m)}
              onEnsureConversation={ensureConversation}
              onRefreshConversations={loadConversations}
              onMessagesChange={setMessages}
              onNavigate={setSection}
              preAttachedFile={preAttachedFile}
              onClearPreAttached={() => setPreAttachedFile(null)}
              hasPreviousChats={conversations.length > 0}
            />
          )}

          {section === "code" && (
            <CodeStudioWorkspace
              installedModels={installedModels}
              activeModel={activeModel}
            />
          )}

          {section === "images" && (
            <ImageStudioWorkspace
              onAnimateInVideo={(filename) => {
                setVideoSeedImage(filename);
                setSection("videos");
              }}
            />
          )}

          {section === "videos" && (
            <VideoStudioWorkspace initialImageFilename={videoSeedImage} />
          )}

          {section === "projects" && (
            <ProjectsWorkspace
              onOpenProjectChat={(projectId) => void handleNewChat(projectId)}
              onSelectConversation={(convId) => void selectConversation(convId)}
            />
          )}

          {section === "library" && (
            <LibraryWorkspace
              onAskInChat={(file) => {
                setPreAttachedFile(file);
                setSection("chat");
              }}
            />
          )}

          {section === "models" && (
            <ModelManagerWorkspace
              runtime={runtime}
              installed={installedModels}
              available={availableCatalog}
              preferences={modelPrefs}
              onRefresh={loadModels}
              onUseInChat={(modelName) => {
                setActiveModel(modelName);
                setSection("chat");
              }}
            />
          )}

          {section === "playground" && (
            <PlaygroundWorkspace installedModels={installedModels} />
          )}

          {section === "memory" && <MemoryCentreWorkspace />}

          {section === "voice" && (
            <VoiceAssistantWorkspace
              installedModels={installedModels}
              activeModel={activeModel}
            />
          )}

          {section === "tools" && <AIToolsWorkspace activeModel={activeModel} />}

          {section === "dashboard" && <SystemDashboardWorkspace />}

          {section === "settings" && <SettingsWorkspace />}
        </div>
      </div>
    </div>
  );
}
