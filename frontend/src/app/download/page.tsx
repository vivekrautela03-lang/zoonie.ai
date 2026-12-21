"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Folder,
  Globe,
  HardDrive,
  Loader2,
  Mic,
  PackageCheck,
  Shield,
  Smartphone,
  WifiOff,
  X,
} from "lucide-react";
import { ZoonieLogo } from "@/components/ZoonieLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { API_BASE } from "@/lib/api";

interface DownloadPackage {
  id: "windows" | "macos" | "linux";
  platform: string;
  subtitle: string;
  filename: string;
  size_bytes: number;
  size_label: string;
  sha256: string;
  version: string;
  format: string;
  auto_installs?: string;
  download_url?: string;
  static_url?: string;
}

interface CoreModelStatus {
  name: string;
  role: string;
  size: string;
  installed: boolean;
}

interface CatalogResponse {
  version: string;
  built_at?: string;
  packages: DownloadPackage[];
  lan_ip?: string | null;
  local_setup?: {
    ollama_running: boolean;
    ollama_version: string | null;
    installed_count: number;
    total_count: number;
    models: CoreModelStatus[];
  };
}

type DetectedPlatform = "windows" | "macos" | "linux" | "ios" | "android";

/* Clean monochrome platform marks (no flashy gradients) */
function WindowsMark({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M3 4.5 11.2 3.3v8.1H3V4.5Zm9.4-1.4L21 2v9.4h-8.6V3.1ZM3 12.6h8.2v8.1L3 19.5v-6.9Zm9.4 0H21V22l-8.6-1.1v-8.3Z" />
    </svg>
  );
}

function AppleMark({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M16.37 12.68c-.02-2.25 1.84-3.34 1.92-3.39-1.05-1.53-2.68-1.74-3.26-1.76-1.39-.14-2.72.82-3.42.82-.71 0-1.8-.8-2.96-.78-1.52.02-2.92.89-3.7 2.25-1.58 2.74-.4 6.8 1.13 9.02.75 1.09 1.65 2.31 2.83 2.27 1.14-.05 1.57-.73 2.94-.73 1.37 0 1.76.73 2.96.71 1.23-.02 2-1.11 2.74-2.2.86-1.26 1.22-2.49 1.24-2.55-.03-.01-2.39-.92-2.42-3.66ZM14.12 6.02c.62-.76 1.04-1.81.93-2.86-.9.04-1.99.6-2.63 1.35-.57.66-1.08 1.73-.94 2.75 1 .08 2.02-.5 2.64-1.24Z" />
    </svg>
  );
}

function LinuxMark({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="m7.5 10 3 2.5-3 2.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 15h3.5" strokeLinecap="round" />
    </svg>
  );
}

function AndroidMark({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M17.6 9.48 19.44 6.3a.45.45 0 0 0-.16-.62.45.45 0 0 0-.62.16l-1.88 3.24a11.3 11.3 0 0 0-9.56 0L5.34 5.84a.45.45 0 0 0-.62-.16.45.45 0 0 0-.16.62L6.4 9.48A10.6 10.6 0 0 0 1 18h22a10.6 10.6 0 0 0-5.4-8.52ZM7.5 14.75a1.1 1.1 0 1 1 0-2.2 1.1 1.1 0 0 1 0 2.2Zm9 0a1.1 1.1 0 1 1 0-2.2 1.1 1.1 0 0 1 0 2.2Z" />
    </svg>
  );
}

const FALLBACK_MODELS: CoreModelStatus[] = [
  { name: "llama3.2:3b", role: "Everyday writing & voice", size: "2.0 GB", installed: false },
  { name: "qwen2.5-coder:3b", role: "Code Studio & file edits", size: "1.9 GB", installed: false },
  { name: "qwen3.5:4b", role: "Deep analysis & research", size: "3.3 GB", installed: false },
  { name: "deepseek-r1:1.5b", role: "Step-by-step problem solving", size: "1.1 GB", installed: false },
  { name: "moondream:latest", role: "Reading photos & screenshots", size: "1.7 GB", installed: false },
  { name: "nomic-embed-text:latest", role: "Searching your PDFs & notes", size: "0.3 GB", installed: false },
];

const FALLBACK_PACKAGES: DownloadPackage[] = [
  {
    id: "windows",
    platform: "Windows",
    subtitle: "Windows 10 & 11 (64-bit)",
    filename: "ZOONIE-1.0.0-Windows-Setup.zip",
    size_bytes: 23000,
    size_label: "23 KB",
    sha256: "",
    version: "1.0.0",
    format: "All-in-One Installer",
    auto_installs: "App + Ollama + all 6 local models",
    download_url: "/api/downloads/file/ZOONIE-1.0.0-Windows-Setup.zip",
  },
  {
    id: "macos",
    platform: "macOS",
    subtitle: "Apple Silicon & Intel (macOS 12+)",
    filename: "ZOONIE-1.0.0-macOS.zip",
    size_bytes: 23000,
    size_label: "23 KB",
    sha256: "",
    version: "1.0.0",
    format: "macOS App Bundle",
    auto_installs: "App + Ollama + all 6 local models",
    download_url: "/api/downloads/file/ZOONIE-1.0.0-macOS.zip",
  },
  {
    id: "linux",
    platform: "Linux",
    subtitle: "Ubuntu, Fedora, Debian, Arch",
    filename: "ZOONIE-1.0.0-Linux.tar.gz",
    size_bytes: 22000,
    size_label: "22 KB",
    sha256: "",
    version: "1.0.0",
    format: "tar.gz Package",
    auto_installs: "App + Ollama + all 6 local models",
    download_url: "/api/downloads/file/ZOONIE-1.0.0-Linux.tar.gz",
  },
];

const FAQS = [
  {
    q: "Do I have to install Ollama or download models manually?",
    a: "No. Running the Windows, macOS, or Linux installer checks for Ollama, installs it automatically if missing, downloads all 6 core local models (writing, coding, reasoning, vision, and document search), and adds your desktop shortcut in one pass. Anything already on your machine is skipped automatically.",
  },
  {
    q: "Does ZOONIE keep working when I'm offline?",
    a: "Yes. After the first automatic setup finishes, signing in, reading past chats, searching your own PDFs, editing code in your local folders, and using voice commands all run directly on your device without internet.",
  },
  {
    q: "How do I put ZOONIE on my iPhone, iPad, or Android phone?",
    a: "Open this page in Safari on iOS or Chrome on Android. On Android, tap 'Install on Android' for a one-tap standalone install. On iPhone or iPad, tap Safari's Share icon and choose 'Add to Home Screen'. It opens full-screen without browser toolbars.",
  },
  {
    q: "Where do my conversations and files live?",
    a: "Everything stays inside your local ZOONIE folder in an encrypted local SQLite database. There is no cloud account, no subscription, and no telemetry.",
  },
];

function detectClientPlatform(): DetectedPlatform {
  if (typeof navigator === "undefined") return "windows";
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return "ios";
  if (/android/.test(ua)) return "android";
  if (/mac os x|macintosh/.test(ua)) return "macos";
  if (/linux/.test(ua)) return "linux";
  return "windows";
}

export default function DownloadWebsitePage() {
  const [platform, setPlatform] = useState<DetectedPlatform>("windows");
  const [catalog, setCatalog] = useState<CatalogResponse>({
    version: "1.0.0",
    packages: FALLBACK_PACKAGES,
    lan_ip: null,
    local_setup: {
      ollama_running: false,
      ollama_version: null,
      installed_count: 0,
      total_count: FALLBACK_MODELS.length,
      models: FALLBACK_MODELS,
    },
  });
  const [canInstallPwa, setCanInstallPwa] = useState(false);
  const [pwaInstalled, setPwaInstalled] = useState(false);
  const [previewTab, setPreviewTab] = useState<"write" | "code" | "voice">("write");
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [mobileModal, setMobileModal] = useState<"ios" | "android" | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);
  const [syncingModels, setSyncingModels] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string>("");

  const isLocalHost =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

  const fetchCatalog = useCallback(() => {
    const loadStatic = () =>
      fetch("/downloads/manifest.json")
        .then((r) => (r.ok ? r.json() : null))
        .then((data: CatalogResponse | null) => {
          if (data && Array.isArray(data.packages) && data.packages.length > 0) {
            setCatalog((prev) => ({
              ...prev,
              ...data,
              local_setup: prev.local_setup,
            }));
          }
        })
        .catch(() => {});

    if (typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")) {
      fetch(`${API_BASE}/api/downloads/catalog`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: CatalogResponse | null) => {
          if (data && Array.isArray(data.packages) && data.packages.length > 0) {
            setCatalog(data);
          } else {
            void loadStatic();
          }
        })
        .catch(() => void loadStatic());
    } else {
      void loadStatic();
    }
  }, []);

  useEffect(() => {
    setPlatform(detectClientPlatform());
    if (typeof window !== "undefined") {
      if (window.__zoonieInstallPrompt) setCanInstallPwa(true);
      if (window.matchMedia("(display-mode: standalone)").matches) setPwaInstalled(true);

      const onReady = () => setCanInstallPwa(true);
      const onInstalled = () => {
        setCanInstallPwa(false);
        setPwaInstalled(true);
      };
      window.addEventListener("zoonie:install-ready", onReady);
      window.addEventListener("zoonie:installed", onInstalled);
      fetchCatalog();

      return () => {
        window.removeEventListener("zoonie:install-ready", onReady);
        window.removeEventListener("zoonie:installed", onInstalled);
      };
    }
  }, [fetchCatalog]);

  const packagesById: Record<string, DownloadPackage> = {};
  for (const p of catalog.packages) packagesById[p.id] = p;
  const primaryDesktopPkg = packagesById[platform] || packagesById["windows"] || catalog.packages[0];

  const setup = catalog.local_setup;
  const modelsList = setup?.models && setup.models.length > 0 ? setup.models : FALLBACK_MODELS;
  const allModelsReady = Boolean(setup && setup.total_count > 0 && setup.installed_count >= setup.total_count);

  const mobileUrl =
    typeof window !== "undefined"
      ? catalog.lan_ip
        ? `${window.location.protocol}//${catalog.lan_ip}:${window.location.port || "3001"}/download`
        : window.location.href
      : "http://localhost:3001/download";

  const handleTriggerPwaInstall = async (fallbackGuide: "ios" | "android" = "android") => {
    const promptEvt = typeof window !== "undefined" ? window.__zoonieInstallPrompt : null;
    if (promptEvt) {
      await promptEvt.prompt();
      const choice = await promptEvt.userChoice;
      if (choice.outcome === "accepted") {
        setPwaInstalled(true);
        setCanInstallPwa(false);
      }
      return;
    }
    setMobileModal(fallbackGuide);
  };

  const handleDownloadFile = (pkg: DownloadPackage) => {
    const url = isLocalHost && pkg.download_url ? `${API_BASE}${pkg.download_url}` : pkg.static_url || `/downloads/${pkg.filename}`;
    const a = document.createElement("a");
    a.href = url;
    a.download = pkg.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setDownloadNotice(
      pkg.id === "windows"
        ? `Downloading ${pkg.filename}. Extract it and double-click Install-ZOONIE.cmd — it installs the app, Ollama, and all 6 local models automatically.`
        : pkg.id === "macos"
          ? `Downloading ${pkg.filename}. Unzip and double-click Install-ZOONIE.command — it sets up Ollama, all 6 local models, and ZOONIE.app automatically.`
          : `Downloading ${pkg.filename}. Extract and run bash install-zoonie.sh to install Ollama, all 6 local models, and your desktop launcher.`
    );
  };

  const handleInstallAllModelsNow = async () => {
    setSyncingModels(true);
    setSyncStatus("Checking local models...");
    try {
      const resp = await fetch(`${API_BASE}/api/downloads/install-models`, { method: "POST" });
      if (!resp.ok || !resp.body) {
        const txt = await resp.text();
        throw new Error(txt || "Could not start model sync.");
      }
      const reader = resp.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const evt = JSON.parse(line.slice(6));
            if (evt.type === "model_start") {
              setSyncStatus(`Installing ${evt.model} (${evt.index}/${evt.total})...`);
            } else if (evt.type === "progress") {
              const pct = evt.percent != null ? ` · ${evt.percent}%` : "";
              setSyncStatus(`${evt.model}: ${evt.status}${pct}`);
            } else if (evt.type === "model_ready") {
              setSyncStatus(`Ready: ${evt.model} (${evt.index}/${evt.total})`);
              fetchCatalog();
            } else if (evt.type === "done") {
              setSyncStatus(`All ${evt.installed_count}/${evt.total} local models are ready.`);
              fetchCatalog();
            }
          } catch {
            // ignore malformed sse chunk
          }
        }
      }
    } catch (err) {
      setSyncStatus(err instanceof Error ? err.message : "Model sync failed.");
    } finally {
      setSyncingModels(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore
    }
  };

  const renderPlatformIcon = (id: DetectedPlatform, className = "h-4 w-4") => {
    if (id === "windows") return <WindowsMark className={className} />;
    if (id === "macos" || id === "ios") return <AppleMark className={className} />;
    if (id === "android") return <AndroidMark className={className} />;
    return <LinuxMark className={className} />;
  };

  const primaryButtonLabel =
    platform === "macos"
      ? "Download for macOS"
      : platform === "linux"
        ? "Download for Linux"
        : platform === "ios"
          ? "Install on iPhone & iPad"
          : platform === "android"
            ? "Install on Android"
            : "Download for Windows";

  return (
    <div className="min-h-screen bg-[#faf8f5] dark:bg-[#111113] text-[#141413] dark:text-[#f2f1ed] transition-colors">
      {/* Editorial Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#e9e6df] dark:border-white/10 bg-[#faf8f5]/85 dark:bg-[#111113]/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/download" className="flex items-center gap-2.5 group">
            <ZoonieLogo variant="mark" className="h-6 w-auto transition-transform group-hover:scale-105" />
            <span className="text-[15px] font-semibold tracking-[0.18em]">ZOONIE</span>
          </Link>

          <nav className="hidden md:flex items-center gap-8 text-[13.5px] text-[#5e5c56] dark:text-[#a6a49d]">
            <a href="#preview" className="hover:text-[#141413] dark:hover:text-white transition">
              Overview
            </a>
            <a href="#downloads" className="hover:text-[#141413] dark:hover:text-white transition">
              Download
            </a>
            <a href="#included" className="hover:text-[#141413] dark:hover:text-white transition">
              What&apos;s included
            </a>
            <a href="#faq" className="hover:text-[#141413] dark:hover:text-white transition">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            <Link
              href="/login"
              className="hidden sm:inline-flex items-center rounded-full px-3.5 py-1.5 text-[13px] font-medium text-[#5e5c56] dark:text-[#b4b2aa] hover:text-[#141413] dark:hover:text-white transition"
            >
              Sign in
            </Link>
            <Link
              href="/chat"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#141413] dark:bg-[#f2f1ed] px-4 py-1.5 text-[13px] font-medium text-[#faf8f5] dark:text-[#141413] hover:opacity-90 transition shadow-xs"
            >
              <span>Open App</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Warm Editorial Hero */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[420px] opacity-60 dark:opacity-25"
            style={{
              background:
                "radial-gradient(60% 55% at 50% 0%, rgba(214, 206, 192, 0.45) 0%, rgba(250, 248, 245, 0) 100%)",
            }}
          />

          <div className="relative mx-auto max-w-4xl px-6 pt-16 pb-12 sm:pt-24 sm:pb-16 text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#e3dfd7] dark:border-white/12 bg-white/90 dark:bg-[#18181c] px-3.5 py-1 text-xs font-medium text-[#5e5c56] dark:text-[#b4b2aa] shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
              <span>Version {catalog.version} · All-in-one installer for Desktop, Phone &amp; Web</span>
            </div>

            <h1 className="mt-7 text-[40px] sm:text-[62px] font-semibold tracking-[-0.035em] leading-[1.04] text-[#141413] dark:text-[#f6f5f0]">
              A calmer workspace
              <span className="block text-[#6b6860] dark:text-[#9c9990]">
                that lives on your device.
              </span>
            </h1>

            <p className="mx-auto mt-6 max-w-2xl text-[16px] sm:text-[18px] leading-[1.6] text-[#5e5c56] dark:text-[#a6a49d]">
              Write, work through code in your own folders, search your PDFs, or speak hands-free —
              with everything running privately on your hardware. One installer sets up the app,
              runtime, and every local model automatically.
            </p>

            {/* Primary Auto-Detected Download Controls */}
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              {platform === "ios" || platform === "android" ? (
                <button
                  type="button"
                  onClick={() => void handleTriggerPwaInstall(platform)}
                  className="inline-flex h-12 items-center gap-2.5 rounded-full bg-[#141413] dark:bg-[#f2f1ed] px-7 text-sm font-medium text-[#faf8f5] dark:text-[#141413] shadow-[0_8px_24px_-8px_rgba(20,20,19,0.35)] hover:opacity-92 transition cursor-pointer"
                >
                  {renderPlatformIcon(platform)}
                  <span>{primaryButtonLabel}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => primaryDesktopPkg && handleDownloadFile(primaryDesktopPkg)}
                  className="inline-flex h-12 items-center gap-2.5 rounded-full bg-[#141413] dark:bg-[#f2f1ed] px-7 text-sm font-medium text-[#faf8f5] dark:text-[#141413] shadow-[0_8px_24px_-8px_rgba(20,20,19,0.35)] hover:opacity-92 transition cursor-pointer"
                >
                  {renderPlatformIcon(platform)}
                  <span>{primaryButtonLabel}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleTriggerPwaInstall(platform === "ios" ? "ios" : "android")}
                className="inline-flex h-12 items-center gap-2 rounded-full border border-[#ddd9d0] dark:border-white/15 bg-white dark:bg-[#18181c] px-6 text-sm font-medium text-[#141413] dark:text-[#f2f1ed] hover:bg-[#f4f1eb] dark:hover:bg-white/8 transition cursor-pointer"
              >
                <Smartphone className="h-4 w-4 text-[#5e5c56] dark:text-[#a6a49d]" />
                <span>
                  {pwaInstalled
                    ? "Installed on this device"
                    : canInstallPwa
                      ? "Install Instant App"
                      : "Install on Phone / Browser"}
                </span>
              </button>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-xs text-[#7c7972] dark:text-[#8c8982]">
              <span>Free to download</span>
              <span>·</span>
              <span>Installs all 6 local models automatically</span>
              <span>·</span>
              <a
                href="#downloads"
                className="underline decoration-[#c8c3b8] underline-offset-4 hover:text-[#141413] dark:hover:text-white transition"
              >
                All 6 platforms
              </a>
            </div>

            {downloadNotice && (
              <div className="mx-auto mt-6 max-w-xl rounded-2xl border border-[#ddd9d0] dark:border-white/12 bg-white dark:bg-[#18181c] px-4 py-3 text-left text-xs text-[#3b3a36] dark:text-[#d5d3cb] flex items-start justify-between gap-3 shadow-xs">
                <div className="flex items-start gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span className="leading-relaxed">{downloadNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDownloadNotice(null)}
                  className="opacity-60 hover:opacity-100 cursor-pointer"
                  aria-label="Dismiss download notice"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Tactile Desktop Window Showcase */}
        <section id="preview" className="mx-auto max-w-5xl px-6 pb-20">
          <div className="rounded-[28px] border border-[#e5e1d8] dark:border-white/10 bg-[#f2efe8]/70 dark:bg-[#17171b] p-2 sm:p-3 shadow-[0_30px_70px_-30px_rgba(20,20,19,0.16)]">
            <div className="overflow-hidden rounded-[20px] border border-[#e6e3db] dark:border-white/10 bg-white dark:bg-[#141418]">
              {/* Window Top Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eeece6] dark:border-white/10 bg-[#faf8f5] dark:bg-[#19191e] px-5 py-3">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#d8d4cb] dark:bg-white/15" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#d8d4cb] dark:bg-white/15" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#d8d4cb] dark:bg-white/15" />
                  <span className="ml-2.5 text-xs font-medium text-[#7c7972] dark:text-[#8c8982]">
                    ZOONIE Desktop
                  </span>
                </div>

                <div className="flex items-center gap-1 rounded-full border border-[#e6e3db] dark:border-white/10 bg-white dark:bg-[#121216] p-1 text-xs">
                  {[
                    { id: "write" as const, label: "Writing & Notes" },
                    { id: "code" as const, label: "Code on PC" },
                    { id: "voice" as const, label: "Voice" },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setPreviewTab(t.id)}
                      className={`rounded-full px-3.5 py-1 font-medium transition cursor-pointer ${
                        previewTab === t.id
                          ? "bg-[#141413] dark:bg-[#f2f1ed] text-[#faf8f5] dark:text-[#141413]"
                          : "text-[#5e5c56] dark:text-[#a6a49d] hover:text-[#141413] dark:hover:text-white"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Window Body */}
              <div className="grid grid-cols-1 md:grid-cols-[215px_1fr] min-h-[350px]">
                <div className="hidden md:flex flex-col justify-between border-r border-[#eeece6] dark:border-white/10 bg-[#faf8f5] dark:bg-[#16161b] p-4">
                  <div className="space-y-1">
                    <div className="mb-4 flex items-center gap-2 px-2">
                      <ZoonieLogo variant="mark" className="h-4 w-auto" />
                      <span className="text-xs font-semibold tracking-[0.16em]">ZOONIE</span>
                    </div>
                    {[
                      { label: "Chat", active: previewTab === "write" },
                      { label: "Code Studio", active: previewTab === "code" },
                      { label: "Voice", active: previewTab === "voice" },
                      { label: "Documents", active: false },
                      { label: "Projects", active: false },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className={`rounded-lg px-2.5 py-1.5 text-xs transition ${
                          item.active
                            ? "bg-[#ebe8e0] dark:bg-white/10 font-medium text-[#141413] dark:text-white"
                            : "text-[#6e6c66] dark:text-[#9a9890]"
                        }`}
                      >
                        {item.label}
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl border border-[#e6e3db] dark:border-white/10 bg-white dark:bg-[#1c1c22] px-3 py-2 text-[11px] text-[#5e5c56] dark:text-[#a6a49d] flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                    <span>Running locally</span>
                  </div>
                </div>

                <div className="p-6 sm:p-9 flex flex-col justify-between">
                  {previewTab === "write" && (
                    <div className="space-y-6 max-w-2xl">
                      <div className="flex justify-end">
                        <div className="rounded-2xl bg-[#f3f0e9] dark:bg-white/10 px-4 py-2.5 text-sm text-[#141413] dark:text-[#f2f1ed]">
                          Can you tighten this note for my team so it sounds calm and clear?
                        </div>
                      </div>
                      <div className="space-y-3 text-sm leading-relaxed text-[#2c2b28] dark:text-[#dfddd6]">
                        <p>Here is a cleaner version you can send right away:</p>
                        <div className="rounded-xl border border-[#ebe8e0] dark:border-white/10 bg-[#faf8f5] dark:bg-[#19191f] p-4 text-[13.5px] leading-relaxed">
                          &ldquo;Quick update on Friday&apos;s release: the new onboarding flow is
                          ready for review, and we moved the billing polish to next Tuesday so QA
                          has room to test properly. Let me know if anything blocks you.&rdquo;
                        </div>
                        <p className="text-xs text-[#7c7972] dark:text-[#8c8982]">
                          Answered locally in 0.4s · Saved on your drive
                        </p>
                      </div>
                    </div>
                  )}

                  {previewTab === "code" && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6e6c66] dark:text-[#9a9890]">
                        <span className="inline-flex items-center gap-1.5 font-mono">
                          <Folder className="h-3.5 w-3.5" />
                          ~/projects/invoice-helper/app.py
                        </span>
                        <span className="rounded-full border border-emerald-600/25 bg-emerald-600/8 px-2.5 py-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                          Review diff before saving
                        </span>
                      </div>
                      <div className="rounded-xl bg-[#151518] p-4 font-mono text-xs leading-6 text-[#e4e3de] overflow-x-auto">
                        <div className="text-[#8b8982]">@@ -14,3 +14,4 @@ def format_total(items):</div>
                        <div className="bg-red-500/15 text-red-300 px-2 -mx-2">
                          -    return sum(i.price for i in items)
                        </div>
                        <div className="bg-emerald-500/15 text-emerald-300 px-2 -mx-2">
                          +    subtotal = sum(i.price * i.qty for i in items)
                        </div>
                        <div className="bg-emerald-500/15 text-emerald-300 px-2 -mx-2">
                          +    return round(subtotal, 2)
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="rounded-lg bg-[#141413] dark:bg-[#f2f1ed] px-3 py-1.5 font-medium text-[#faf8f5] dark:text-[#141413]">
                          Write to folder
                        </span>
                        <span className="rounded-lg border border-[#e5e3dc] dark:border-white/12 px-3 py-1.5 text-[#5e5c56] dark:text-[#a6a49d]">
                          Undo change
                        </span>
                      </div>
                    </div>
                  )}

                  {previewTab === "voice" && (
                    <div className="flex flex-col sm:flex-row items-center gap-7 py-3">
                      <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-full border border-[#e5e1d8] dark:border-white/15 bg-[#f4f1ea] dark:bg-[#1f1f25]">
                        <Mic className="h-8 w-8 text-[#141413] dark:text-[#f2f1ed]" />
                      </div>
                      <div className="space-y-2.5 text-sm">
                        <p className="text-xs uppercase tracking-wider text-[#7c7972] dark:text-[#8c8982]">
                          Hands-free voice &amp; desktop tasks
                        </p>
                        <p className="font-medium text-[#141413] dark:text-white">
                          &ldquo;Check my laptop battery and set a 15-minute timer for a break.&rdquo;
                        </p>
                        <p className="text-[13.5px] text-[#5e5c56] dark:text-[#a6a49d]">
                          Battery is at 88% and charging. Timer set for 15 minutes — I&apos;ll chime
                          when it&apos;s time.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="mt-6 flex items-center justify-between border-t border-[#eeece6] dark:border-white/10 pt-4 text-xs text-[#7c7972] dark:text-[#8c8982]">
                    <span>Zero cloud accounts · Instant offline launch</span>
                    <Link
                      href="/chat"
                      className="inline-flex items-center gap-1 font-medium text-[#141413] dark:text-white hover:underline underline-offset-4"
                    >
                      Open in browser
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* All-Platform Download Matrix */}
        <section
          id="downloads"
          className="border-y border-[#e9e6df] dark:border-white/10 bg-[#f4f1ea]/75 dark:bg-[#151519] py-20"
        >
          <div className="mx-auto max-w-6xl px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="max-w-2xl">
                <h2 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em]">
                  Download for any device.
                </h2>
                <p className="mt-3 text-[15px] leading-relaxed text-[#5e5c56] dark:text-[#a6a49d]">
                  Every desktop installer sets up the standalone app, Ollama runtime, and all 6
                  offline models automatically. On phones, add ZOONIE straight to your home screen.
                </p>
              </div>
              <p className="text-xs font-mono text-[#7c7972] dark:text-[#8c8982]">
                Release v{catalog.version} · Verified SHA-256
              </p>
            </div>

            {/* Desktop Platforms */}
            <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-5">
              {catalog.packages.map((pkg) => {
                const isDetected = platform === pkg.id;
                return (
                  <div
                    key={pkg.id}
                    className={`flex flex-col justify-between rounded-2xl border p-6 transition ${
                      isDetected
                        ? "border-[#141413] dark:border-white/40 bg-white dark:bg-[#1b1b21] shadow-[0_12px_32px_-16px_rgba(20,20,19,0.2)]"
                        : "border-[#e5e1d8] dark:border-white/10 bg-white dark:bg-[#18181d] hover:border-[#c9c4b8] dark:hover:border-white/20"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#e8e5dd] dark:border-white/10 bg-[#faf8f5] dark:bg-[#131317]">
                          {renderPlatformIcon(pkg.id, "h-5 w-5 text-[#141413] dark:text-[#f2f1ed]")}
                        </div>
                        {isDetected && (
                          <span className="rounded-full bg-[#141413] dark:bg-[#f2f1ed] px-2.5 py-0.5 text-[11px] font-medium text-[#faf8f5] dark:text-[#141413]">
                            Recommended
                          </span>
                        )}
                      </div>

                      <h3 className="mt-5 text-lg font-semibold">{pkg.platform}</h3>
                      <p className="mt-1 text-xs text-[#6e6c66] dark:text-[#9a9890]">
                        {pkg.subtitle}
                      </p>

                      <div className="mt-4 rounded-xl bg-[#faf8f5] dark:bg-[#131317] border border-[#eeece6] dark:border-white/8 px-3 py-2 text-[11.5px] text-[#4c4a45] dark:text-[#c7c5be] flex items-center gap-2">
                        <PackageCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span>{pkg.auto_installs || "App + Ollama + all 6 local models"}</span>
                      </div>

                      <div className="mt-3.5 flex items-center gap-2.5 text-xs text-[#7c7972] dark:text-[#8c8982]">
                        <span>v{pkg.version}</span>
                        <span>·</span>
                        <span>{pkg.format}</span>
                        <span>·</span>
                        <span>{pkg.size_label}</span>
                      </div>
                    </div>

                    <div className="mt-6 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => handleDownloadFile(pkg)}
                        className={`flex h-10 w-full items-center justify-center gap-2 rounded-xl text-xs font-medium transition cursor-pointer ${
                          isDetected
                            ? "bg-[#141413] dark:bg-[#f2f1ed] text-[#faf8f5] dark:text-[#141413] hover:opacity-90"
                            : "border border-[#dcd8ce] dark:border-white/15 bg-[#faf8f5] dark:bg-[#131317] hover:bg-[#efece4] dark:hover:bg-white/8"
                        }`}
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download {pkg.platform}</span>
                      </button>

                      {pkg.sha256 && (
                        <button
                          type="button"
                          onClick={() => void handleCopy(pkg.id, pkg.sha256)}
                          className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-[11px] font-mono text-[#7c7972] dark:text-[#8c8982] hover:bg-[#f5f3ee] dark:hover:bg-white/5 cursor-pointer"
                          title="Copy SHA-256 checksum"
                        >
                          <span className="truncate">SHA-256: {pkg.sha256.slice(0, 16)}…</span>
                          {copiedKey === pkg.id ? (
                            <Check className="h-3 w-3 shrink-0 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3 shrink-0" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Mobile & Web Platforms */}
            <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="flex flex-col justify-between rounded-2xl border border-[#e5e1d8] dark:border-white/10 bg-white dark:bg-[#18181d] p-6">
                <div>
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#e8e5dd] dark:border-white/10 bg-[#faf8f5] dark:bg-[#131317]">
                    <AppleMark className="h-5 w-5" />
                  </div>
                  <h3 className="mt-5 text-lg font-semibold">iPhone &amp; iPad</h3>
                  <p className="mt-1 text-xs text-[#6e6c66] dark:text-[#9a9890]">
                    iOS 15+ · Standalone Home Screen App
                  </p>
                  <p className="mt-3 text-xs leading-relaxed text-[#5e5c56] dark:text-[#a6a49d]">
                    Installs cleanly through Safari with its own icon and runs free offline models
                    directly on your iPhone (WebGPU &amp; CPU fallback) — even in Airplane Mode.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileModal("ios")}
                  className="mt-6 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#dcd8ce] dark:border-white/15 bg-[#faf8f5] dark:bg-[#131317] text-xs font-medium hover:bg-[#efece4] dark:hover:bg-white/8 transition cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Install on iOS</span>
                </button>
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-[#e5e1d8] dark:border-white/10 bg-white dark:bg-[#18181d] p-6">
                <div>
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#e8e5dd] dark:border-white/10 bg-[#faf8f5] dark:bg-[#131317]">
                    <AndroidMark className="h-5 w-5" />
                  </div>
                  <h3 className="mt-5 text-lg font-semibold">Android</h3>
                  <p className="mt-1 text-xs text-[#6e6c66] dark:text-[#9a9890]">
                    Android 10+ · Chrome, Edge &amp; Brave
                  </p>
                  <p className="mt-3 text-xs leading-relaxed text-[#5e5c56] dark:text-[#a6a49d]">
                    One-tap standalone install with free on-device Llama, Qwen, DeepSeek &amp;
                    SmolLM2 models cached right on your phone for 100% offline chat &amp; voice.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleTriggerPwaInstall("android")}
                  className="mt-6 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#dcd8ce] dark:border-white/15 bg-[#faf8f5] dark:bg-[#131317] text-xs font-medium hover:bg-[#efece4] dark:hover:bg-white/8 transition cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{pwaInstalled ? "Installed" : "Install on Android"}</span>
                </button>
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-[#e5e1d8] dark:border-white/10 bg-white dark:bg-[#18181d] p-6">
                <div>
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#e8e5dd] dark:border-white/10 bg-[#faf8f5] dark:bg-[#131317]">
                    <Globe className="h-5 w-5" />
                  </div>
                  <h3 className="mt-5 text-lg font-semibold">Web Browser</h3>
                  <p className="mt-1 text-xs text-[#6e6c66] dark:text-[#9a9890]">
                    Chrome, Safari, Edge &amp; Firefox
                  </p>
                  <p className="mt-3 text-xs leading-relaxed text-[#5e5c56] dark:text-[#a6a49d]">
                    Use ZOONIE immediately right where you are, with your local account and saved
                    history.
                  </p>
                </div>
                <Link
                  href="/chat"
                  className="mt-6 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#dcd8ce] dark:border-white/15 bg-[#faf8f5] dark:bg-[#131317] text-xs font-medium hover:bg-[#efece4] dark:hover:bg-white/8 transition"
                >
                  <span>Open Web App</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Automatic Local Models Bundle & Live Device Status */}
        <section id="included" className="mx-auto max-w-6xl px-6 py-20">
          <div className="rounded-[24px] border border-[#e5e1d8] dark:border-white/10 bg-white dark:bg-[#18181d] p-7 sm:p-10">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-8 border-b border-[#eeece6] dark:border-white/10">
              <div className="max-w-2xl">
                <p className="text-xs font-medium uppercase tracking-wider text-[#7c7972] dark:text-[#8c8982]">
                  Automatic setup
                </p>
                <h2 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-[-0.02em]">
                  Everything installs itself on first run.
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-[#5e5c56] dark:text-[#a6a49d]">
                  When you run the desktop installer, it checks for Ollama, installs it if needed,
                  and downloads all 6 local models below automatically — no terminal commands or
                  manual setup required.
                </p>
              </div>

              <div className="flex flex-col items-start lg:items-end gap-2.5 shrink-0">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#e5e1d8] dark:border-white/12 bg-[#faf8f5] dark:bg-[#131317] px-3.5 py-1.5 text-xs font-medium">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      allModelsReady
                        ? "bg-emerald-600 dark:bg-emerald-400"
                        : setup?.ollama_running
                          ? "bg-amber-500"
                          : "bg-[#9c9990]"
                    }`}
                  />
                  <span>
                    {setup?.ollama_running
                      ? `${setup.installed_count} of ${setup.total_count} local models ready on this PC`
                      : "Desktop installer sets up all 6 models"}
                  </span>
                </div>

                {setup?.ollama_running && !allModelsReady && (
                  <button
                    type="button"
                    disabled={syncingModels}
                    onClick={() => void handleInstallAllModelsNow()}
                    className="inline-flex items-center gap-2 rounded-full bg-[#141413] dark:bg-[#f2f1ed] px-5 py-2 text-xs font-medium text-[#faf8f5] dark:text-[#141413] hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                  >
                    {syncingModels ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    <span>{syncingModels ? "Installing models..." : "Install missing models now"}</span>
                  </button>
                )}

                {syncStatus && (
                  <p className="text-[11px] font-mono text-[#5e5c56] dark:text-[#a6a49d]">
                    {syncStatus}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {modelsList.map((m) => (
                <div
                  key={m.name}
                  className="flex items-start justify-between gap-3 rounded-xl border border-[#eeece6] dark:border-white/8 bg-[#faf8f5] dark:bg-[#131317] p-4"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold truncate">{m.name}</p>
                    <p className="mt-1 text-xs text-[#5e5c56] dark:text-[#a6a49d]">{m.role}</p>
                    <p className="mt-1.5 text-[11px] text-[#8c8982]">{m.size}</p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                      m.installed
                        ? "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400"
                        : "bg-[#e9e6df] dark:bg-white/8 text-[#6e6c66] dark:text-[#9a9890]"
                    }`}
                  >
                    {m.installed && <CheckCircle2 className="h-3 w-3" />}
                    {m.installed ? "Ready" : "Auto"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Three Quiet Human Principles */}
        <section className="mx-auto max-w-6xl px-6 pb-20">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-10 border-t border-[#e9e6df] dark:border-white/10 pt-14">
            <div className="space-y-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e5e1d8] dark:border-white/10 bg-white dark:bg-[#18181d]">
                <Shield className="h-4 w-4" />
              </div>
              <h3 className="text-base font-semibold">Private by default</h3>
              <p className="text-sm leading-relaxed text-[#5e5c56] dark:text-[#a6a49d]">
                Accounts are protected locally with Argon2id, and your chats, notes, and PDFs live
                in a regular folder on your own drive.
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e5e1d8] dark:border-white/10 bg-white dark:bg-[#18181d]">
                <WifiOff className="h-4 w-4" />
              </div>
              <h3 className="text-base font-semibold">Works on a flight</h3>
              <p className="text-sm leading-relaxed text-[#5e5c56] dark:text-[#a6a49d]">
                Once the installer finishes pulling your local models, everything works offline —
                writing, coding, voice commands, and searching your own files.
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e5e1d8] dark:border-white/10 bg-white dark:bg-[#18181d]">
                <HardDrive className="h-4 w-4" />
              </div>
              <h3 className="text-base font-semibold">Connected to real folders</h3>
              <p className="text-sm leading-relaxed text-[#5e5c56] dark:text-[#a6a49d]">
                Open any project folder on your computer, review diffs before saving, or use voice
                to check your system and launch apps.
              </p>
            </div>
          </div>
        </section>

        {/* Calm FAQ Section */}
        <section id="faq" className="mx-auto max-w-3xl px-6 pb-24">
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-center">
            Common questions
          </h2>
          <div className="mt-8 divide-y divide-[#e9e6df] dark:divide-white/10 border-y border-[#e9e6df] dark:border-white/10">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="py-4">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 text-left text-sm font-medium cursor-pointer"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#7c7972] transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="mt-3 text-sm leading-relaxed text-[#5e5c56] dark:text-[#a6a49d]">
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Minimal Editorial Footer */}
      <footer className="border-t border-[#e9e6df] dark:border-white/10 py-10">
        <div className="mx-auto flex max-w-6xl flex-col sm:flex-row items-center justify-between gap-4 px-6 text-xs text-[#7c7972] dark:text-[#8c8982]">
          <div className="flex items-center gap-2.5">
            <ZoonieLogo variant="mark" className="h-4 w-auto" />
            <span className="font-medium text-[#141413] dark:text-[#f2f1ed]">ZOONIE</span>
            <span>· Version {catalog.version}</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#downloads" className="hover:text-[#141413] dark:hover:text-white transition">
              Downloads
            </a>
            <a href="#included" className="hover:text-[#141413] dark:hover:text-white transition">
              Included models
            </a>
            <Link href="/chat" className="hover:text-[#141413] dark:hover:text-white transition">
              Open App
            </Link>
            <Link href="/login" className="hover:text-[#141413] dark:hover:text-white transition">
              Sign in
            </Link>
          </div>
        </div>
      </footer>

      {/* Mobile / Browser Standalone Install Modal */}
      {mobileModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          onClick={() => setMobileModal(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#e5e1d8] dark:border-white/12 bg-white dark:bg-[#18181d] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold">
                  {mobileModal === "ios"
                    ? "Add ZOONIE to your iPhone or iPad"
                    : "Install ZOONIE on Android or Desktop Browser"}
                </h3>
                <p className="mt-1 text-xs text-[#6e6c66] dark:text-[#9a9890]">
                  Opens full-screen with its own home screen icon.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileModal(null)}
                className="rounded-lg p-1 text-[#7c7972] hover:bg-[#f3f0e9] dark:hover:bg-white/10 cursor-pointer"
                aria-label="Close install instructions"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {mobileModal === "ios" ? (
              <ol className="mt-5 space-y-3 text-xs leading-relaxed text-[#3b3a36] dark:text-[#d5d3cb]">
                <li className="flex gap-2.5">
                  <span className="font-mono text-[#8c8982]">1.</span>
                  <span>Open the link below in <strong>Safari</strong> on your iPhone or iPad.</span>
                </li>
                <li className="flex gap-2.5">
                  <span className="font-mono text-[#8c8982]">2.</span>
                  <span>Tap the <strong>Share</strong> icon at the bottom of Safari.</span>
                </li>
                <li className="flex gap-2.5">
                  <span className="font-mono text-[#8c8982]">3.</span>
                  <span>Choose <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</span>
                </li>
              </ol>
            ) : (
              <ol className="mt-5 space-y-3 text-xs leading-relaxed text-[#3b3a36] dark:text-[#d5d3cb]">
                <li className="flex gap-2.5">
                  <span className="font-mono text-[#8c8982]">1.</span>
                  <span>Open the link below in <strong>Chrome</strong> or <strong>Edge</strong>.</span>
                </li>
                <li className="flex gap-2.5">
                  <span className="font-mono text-[#8c8982]">2.</span>
                  <span>Tap the menu (<strong>⋮</strong>) or the install icon in the address bar.</span>
                </li>
                <li className="flex gap-2.5">
                  <span className="font-mono text-[#8c8982]">3.</span>
                  <span>Choose <strong>Install app</strong> (or <strong>Add to Home screen</strong>).</span>
                </li>
              </ol>
            )}

            <div className="mt-5 rounded-xl border border-[#e8e5dd] dark:border-white/10 bg-[#faf8f5] dark:bg-[#131317] p-3">
              <p className="text-[11px] text-[#7c7972] dark:text-[#8c8982]">
                Open on your phone (same Wi-Fi):
              </p>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <code className="truncate text-xs font-mono">{mobileUrl}</code>
                <button
                  type="button"
                  onClick={() => void handleCopy("mobile_url", mobileUrl)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#dcd8ce] dark:border-white/15 bg-white dark:bg-[#1c1c22] px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                >
                  {copiedKey === "mobile_url" ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setMobileModal(null)}
                className="rounded-full bg-[#141413] dark:bg-[#f2f1ed] px-5 py-2 text-xs font-medium text-[#faf8f5] dark:text-[#141413] cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
