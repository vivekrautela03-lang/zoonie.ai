"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { ZoonieLogo } from "@/components/ZoonieLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import DownloadWebsitePage from "@/app/download/page";
import { apiFetch } from "@/lib/api";
import type { InitStatusResponse } from "@/lib/types";
import { useAuth } from "@/stores/AuthContext";

const INITIAL_CHECKS = [
  { id: "database", label: "Database availability" },
  { id: "auth", label: "Authentication service" },
  { id: "runtime", label: "Local AI runtime (Ollama)" },
  { id: "models", label: "Installed local models" },
  { id: "storage", label: "Local storage availability" },
];

function LocalSplashScreen() {
  const router = useRouter();
  const { refreshUser } = useAuth();

  const [initData, setInitData] = useState<InitStatusResponse | null>(null);
  const [checking, setChecking] = useState(true);
  const [backendError, setBackendError] = useState<string | null>(null);

  const runInit = async () => {
    setChecking(true);
    setBackendError(null);
    try {
      const status = await apiFetch<InitStatusResponse>("/api/system/init");
      setInitData(status);
      const activeUser = await refreshUser();
      setChecking(false);

      if (status.ready) {
        if (activeUser) {
          router.replace("/chat");
        } else {
          router.replace("/welcome");
        }
      }
    } catch (err) {
      setChecking(false);
      setBackendError(
        err instanceof Error
          ? err.message
          : "Local ZOONIE backend is not reachable on 127.0.0.1:8765."
      );
    }
  };

  useEffect(() => {
    void runInit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[#fafafb] dark:bg-[#141519] text-[#111217] dark:text-[#f3f4f6] px-6 py-6 transition-colors">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] px-3 py-1 text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#5b5ce6]" />
          <span>Offline-First Local AI</span>
        </div>
        <ThemeToggle />
      </header>

      <main className="mx-auto flex w-full max-w-md flex-col items-center text-center animate-zoonie-enter">
        <ZoonieLogo variant="full" className="h-24 sm:h-28 w-auto" />

        <p className="mt-4 text-xs font-semibold tracking-[0.26em] uppercase text-[#5a5f6d] dark:text-[#a1a7b5]">
          YOUR OFFLINE AI ASSISTANT
        </p>

        <div className="mt-7 h-1 w-48 overflow-hidden rounded-full bg-[#e5e7eb] dark:bg-white/10">
          <div
            className={`h-full rounded-full bg-[#5b5ce6] transition-all duration-500 ${
              checking ? "w-2/3 animate-pulse" : backendError ? "w-1/4 bg-amber-500" : "w-full"
            }`}
          />
        </div>

        <div className="mt-8 w-full rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 text-left shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#5a5f6d] dark:text-[#a1a7b5]">
              System Initialization
            </span>
            {checking && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#5b5ce6]" />}
          </div>

          <ul className="space-y-2.5">
            {INITIAL_CHECKS.map((item) => {
              const found = initData?.checks.find((c) => c.id === item.id);
              return (
                <li key={item.id} className="flex items-start justify-between gap-3 text-sm">
                  <div className="flex items-start gap-2.5">
                    {checking && !found ? (
                      <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#8b91a0]" />
                    ) : found?.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                    )}
                    <div>
                      <p className="font-medium text-[#111217] dark:text-[#f3f4f6] leading-tight">
                        {item.label}
                      </p>
                      <p className="text-xs text-[#5a5f6d] dark:text-[#a1a7b5] mt-0.5">
                        {found
                          ? found.detail
                          : backendError
                            ? "Waiting for local backend"
                            : "Checking..."}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          {backendError && (
            <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/8 p-3.5 text-xs text-amber-800 dark:text-amber-300">
              <p className="font-semibold">Local backend unavailable</p>
              <p className="mt-1 opacity-90">{backendError}</p>
              <p className="mt-1.5 font-mono text-[11px] opacity-80">
                Start backend: .\scripts\start-zoonie.ps1
              </p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void runInit()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#111217] dark:bg-white px-3 py-1.5 text-xs font-medium text-white dark:text-[#111217] hover:opacity-90 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry Check
                </button>
                <button
                  type="button"
                  onClick={() => router.push("/download")}
                  className="rounded-lg border border-[#e5e7eb] dark:border-white/15 px-3 py-1.5 text-xs font-medium hover:bg-[#f3f4f6] dark:hover:bg-white/5 cursor-pointer"
                >
                  Download Page
                </button>
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="text-center text-xs text-[#8b91a0]">
        100% Local Storage • Zero Cloud Authentication • Bound to 127.0.0.1
      </footer>
    </div>
  );
}

export default function HomeEntryPage() {
  const [mode, setMode] = useState<"website" | "local">("website");

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
    ) {
      setMode("local");
    }
  }, []);

  if (mode === "local") {
    return <LocalSplashScreen />;
  }

  // On live hosted deployments (e.g. zoonieai.vercel.app), show the public Download Website directly on /
  return <DownloadWebsitePage />;
}
