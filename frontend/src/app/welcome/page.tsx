"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Code2,
  Cpu,
  Database,
  Film,
  Image as ImageIcon,
  Loader2,
  Lock,
  LogIn,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
} from "lucide-react";
import { ZoonieLogo } from "@/components/ZoonieLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useAuth } from "@/stores/AuthContext";

export default function WelcomePage() {
  const router = useRouter();
  const { continueAsGuest } = useAuth();
  const [guestLoading, setGuestLoading] = useState(false);
  const [error, setError] = useState("");

  const handleGuest = async () => {
    setError("");
    setGuestLoading(true);
    try {
      await continueAsGuest();
      router.push("/chat");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start local guest session.");
      setGuestLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden flex flex-col justify-between bg-[#f8f9fc] dark:bg-[#0d0e13] text-[#111217] dark:text-[#f3f4f6] px-6 py-6 transition-colors">
      {/* Subtle atmospheric radial depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-[540px] w-[760px] -translate-x-1/2 rounded-full opacity-60 dark:opacity-35 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(91,92,230,0.16) 0%, rgba(16,185,129,0.06) 45%, rgba(255,255,255,0) 72%)",
        }}
      />

      {/* Top Bar */}
      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 group">
          <ZoonieLogo
            variant="mark"
            className="h-7 w-auto transition-transform group-hover:scale-105"
          />
          <span className="text-sm font-bold tracking-[0.2em]">ZOONIE</span>
        </Link>
        <div className="flex items-center gap-3">
          <Link
            href="/download"
            className="rounded-full border border-[#e5e7eb] dark:border-white/10 bg-white/80 dark:bg-white/5 px-3 py-1.5 text-xs font-medium text-[#111217] dark:text-[#f3f4f6] hover:border-[#111217]/30 dark:hover:border-white/25 transition backdrop-blur-md"
          >
            Download App
          </Link>
          <Link
            href="/"
            className="rounded-full border border-[#e5e7eb] dark:border-white/10 bg-white/80 dark:bg-white/5 px-3 py-1.5 text-xs font-medium text-[#5a5f6d] dark:text-[#a1a7b5] hover:text-[#111217] dark:hover:text-white transition backdrop-blur-md"
          >
            System Check
          </Link>
          <ThemeToggle />
        </div>
      </header>

      {/* Main Hero & Entry Card */}
      <main className="relative z-10 mx-auto my-8 grid w-full max-w-6xl grid-cols-1 items-center gap-12 lg:grid-cols-[1.2fr_0.95fr] animate-zoonie-enter">
        {/* Left Studio Story */}
        <div className="space-y-7">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#5b5ce6]/25 bg-white/90 dark:bg-[#171921]/90 px-3.5 py-1.5 text-xs font-semibold tracking-wider text-[#5b5ce6] shadow-xs backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5" />
            <span>YOUR OFFLINE AI ASSISTANT</span>
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-bold tracking-tight leading-[1.06]">
            Chat, code, design &amp; create —{" "}
            <span className="text-[#5b5ce6] dark:text-[#818cf8]">100% locally.</span>
          </h1>

          <p className="max-w-xl text-[15px] sm:text-base text-[#5a5f6d] dark:text-[#9ca3af] leading-relaxed">
            ZOONIE combines a ChatGPT-class conversational interface with an autonomous{" "}
            <strong className="font-semibold text-[#111217] dark:text-white">Code Studio</strong>,{" "}
            <strong className="font-semibold text-[#111217] dark:text-white">Offline Image &amp; Video Studios</strong>,{" "}
            and private <strong className="font-semibold text-[#111217] dark:text-white">Document RAG</strong> — powered by free open-source models on your hardware.
          </p>

          {/* Refined Bento Capabilities */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
            {[
              { icon: Code2, title: "Code Studio", desc: "OpenCode-style local multi-file coder" },
              { icon: ImageIcon, title: "Image Studio", desc: "Free local Ollama, SDXL & SVG art" },
              { icon: Film, title: "Video Studio", desc: "Offline AI director & motion reels" },
              { icon: Cpu, title: "Local LLMs", desc: "Dynamic Ollama streaming & tuning" },
              { icon: Database, title: "Private RAG", desc: "SQLite + ChromaDB on your disk" },
              { icon: Lock, title: "Zero Cloud", desc: "Argon2id auth & offline recovery" },
            ].map((feat) => (
              <div
                key={feat.title}
                className="rounded-2xl border border-[#e5e7eb]/90 dark:border-white/10 bg-white/90 dark:bg-[#15171e]/90 p-3.5 shadow-[0_2px_10px_rgba(17,18,23,0.03)] backdrop-blur-sm transition hover:border-[#5b5ce6]/40"
              >
                <div className="mb-2 flex h-7 w-7 items-center justify-center rounded-lg bg-[#5b5ce6]/10 text-[#5b5ce6]">
                  <feat.icon className="h-3.5 w-3.5" />
                </div>
                <p className="text-xs font-semibold">{feat.title}</p>
                <p className="mt-0.5 text-[11px] text-[#5a5f6d] dark:text-[#9ca3af] leading-snug">
                  {feat.desc}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Right Elevated Entry Card */}
        <div className="rounded-[28px] border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#15171e] p-8 sm:p-10 shadow-[0_20px_50px_rgba(17,18,23,0.07)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.45)]">
          <div className="flex flex-col items-center text-center">
            <ZoonieLogo variant="full" className="h-16 w-auto mb-5" />
            <h2 className="text-2xl font-bold tracking-tight">Enter your local studio</h2>
            <p className="mt-1.5 text-sm text-[#5a5f6d] dark:text-[#9ca3af]">
              Private accounts stored strictly on this device.
            </p>
          </div>

          {error && (
            <div className="mt-5 rounded-xl border border-red-500/30 bg-red-500/8 px-4 py-3 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          <div className="mt-7 space-y-3">
            <Link
              href="/signup"
              className="flex h-12 w-full items-center justify-between rounded-2xl bg-[#111217] dark:bg-white px-5 text-sm font-semibold text-white dark:text-[#111217] shadow-sm transition hover:opacity-90 active:scale-[0.99]"
            >
              <span className="flex items-center gap-2.5">
                <UserPlus className="h-4 w-4" />
                Create Local Account
              </span>
              <ArrowRight className="h-4 w-4 opacity-70" />
            </Link>

            <Link
              href="/login"
              className="flex h-12 w-full items-center justify-between rounded-2xl border border-[#e5e7eb] dark:border-white/15 bg-[#f8f9fc] dark:bg-[#1e212b] px-5 text-sm font-semibold text-[#111217] dark:text-[#f3f4f6] transition hover:border-[#5b5ce6]/50 hover:bg-white dark:hover:bg-[#252936]"
            >
              <span className="flex items-center gap-2.5">
                <LogIn className="h-4 w-4 text-[#5b5ce6]" />
                Log in
              </span>
              <ArrowRight className="h-4 w-4 opacity-50" />
            </Link>

            <div className="relative py-2">
              <div className="h-px bg-[#e5e7eb] dark:bg-white/10" />
              <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-white dark:bg-[#15171e] px-3 text-[10px] font-semibold uppercase tracking-widest text-[#8b91a0]">
                Instant Offline Access
              </span>
            </div>

            <button
              type="button"
              onClick={handleGuest}
              disabled={guestLoading}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-[#d1d5db] dark:border-white/20 text-sm font-medium text-[#5a5f6d] dark:text-[#a1a7b5] transition hover:border-[#5b5ce6] hover:bg-[#5b5ce6]/5 hover:text-[#5b5ce6] dark:hover:text-[#818cf8] disabled:opacity-60 cursor-pointer"
            >
              {guestLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <User className="h-4 w-4" />
              )}
              <span>Continue as Offline Guest</span>
            </button>
          </div>

          <div className="mt-6 flex items-center justify-center gap-1.5 text-xs text-[#8b91a0]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#5b5ce6]" />
            <span>Zero API keys • Zero telemetry • Localhost only</span>
          </div>
        </div>
      </main>

      <footer className="relative z-10 text-center text-xs text-[#8b91a0]">
        ZOONIE v1.0 • Local-First AI Assistant, Code Studio &amp; Offline Media Suite
      </footer>
    </div>
  );
}
