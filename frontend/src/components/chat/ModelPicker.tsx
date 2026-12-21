"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Brain,
  Check,
  ChevronDown,
  Code2,
  Cpu,
  Film,
  Image as ImageIcon,
  PenTool,
  Search,
  Smartphone,
  Sparkles,
  Zap,
} from "lucide-react";
import { MOBILE_OFFLINE_MODELS, findMobileModelSpec, getSavedCachedModelIds } from "@/lib/mobileLocalAI";
import type { CatalogModel, InstalledModel, ReadyProfile } from "@/lib/types";

interface ModelPickerProps {
  activeModel: string;
  profiles: ReadyProfile[];
  installedModels: InstalledModel[];
  availableCatalog: CatalogModel[];
  onSelect: (modelId: string) => void;
  placement?: "down" | "up";
}

function profileIcon(id: string) {
  switch (id) {
    case "zoonie:coder":
      return <Code2 className="h-3.5 w-3.5 text-[#5b5ce6]" />;
    case "zoonie:reasoner":
      return <Brain className="h-3.5 w-3.5 text-amber-500" />;
    case "zoonie:creative":
      return <PenTool className="h-3.5 w-3.5 text-pink-500" />;
    case "zoonie:image":
      return <ImageIcon className="h-3.5 w-3.5 text-emerald-500" />;
    case "zoonie:video":
      return <Film className="h-3.5 w-3.5 text-purple-500" />;
    default:
      return <Sparkles className="h-3.5 w-3.5 text-[#5b5ce6]" />;
  }
}

export function ModelPicker({
  activeModel,
  profiles,
  installedModels,
  availableCatalog,
  onSelect,
  placement = "up",
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const installedChat = installedModels.filter((m) => !m.is_embedding_model);
  const installedNames = new Set(installedChat.map((m) => m.name));
  const extraCatalog = availableCatalog.filter(
    (m) => !m.is_embedding_model && !installedNames.has(m.name)
  );

  const q = filter.trim().toLowerCase();
  const filteredProfiles = profiles.filter(
    (p) => !q || p.name.toLowerCase().includes(q) || p.subtitle.toLowerCase().includes(q)
  );
  const filteredInstalled = installedChat.filter(
    (m) => !q || m.name.toLowerCase().includes(q) || m.family.toLowerCase().includes(q)
  );
  const filteredCatalog = extraCatalog.filter(
    (m) =>
      !q ||
      m.name.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q) ||
      m.description.toLowerCase().includes(q)
  );

  const activeProfile = profiles.find((p) => p.id === activeModel);
  const activeDeviceSpec = findMobileModelSpec(activeModel);
  const cachedMobileSet = new Set(getSavedCachedModelIds());
  const filteredMobileModels = MOBILE_OFFLINE_MODELS.filter(
    (m) =>
      !q ||
      m.label.toLowerCase().includes(q) ||
      m.family.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q) ||
      m.description.toLowerCase().includes(q)
  );
  const displayLabel = activeProfile
    ? activeProfile.name
    : activeDeviceSpec
      ? activeDeviceSpec.label
      : activeModel || "ZOONIE Auto";
  const isInstantReady =
    Boolean(activeProfile) || installedNames.has(activeModel) || cachedMobileSet.has(activeModel);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Select ZOONIE model"
        className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] px-3 py-1.5 text-[11.5px] font-semibold text-[#111217] dark:text-[#f3f4f6] hover:border-[#5b5ce6]/60 transition cursor-pointer"
      >
        <span
          className={`h-2 w-2 rounded-full ${
            isInstantReady ? "bg-emerald-500" : "bg-[#5b5ce6]"
          }`}
        />
        {activeProfile ? profileIcon(activeProfile.id) : <Cpu className="h-3.5 w-3.5 text-[#5b5ce6]" />}
        <span className="max-w-[140px] truncate">{displayLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 opacity-60 transition-transform ${
            placement === "up" ? (open ? "" : "rotate-180") : open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          className={`absolute ${
            placement === "up" ? "bottom-11 left-0" : "top-11 right-0"
          } z-50 w-[330px] sm:w-[370px] overflow-hidden rounded-2xl border border-[#e5e7eb] dark:border-white/12 bg-white dark:bg-[#15171e] shadow-[0_20px_50px_rgba(17,18,23,0.18)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.65)] animate-zoonie-enter`}
        >
          {/* Search Input */}
          <div className="border-b border-[#e5e7eb]/80 dark:border-white/10 p-2.5">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8b91a0]" />
              <input
                autoFocus
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Search chat, coding, image & video models..."
                className="h-8 w-full rounded-xl border border-[#e5e7eb] dark:border-white/10 bg-[#f8f9fc] dark:bg-[#0f1015] pl-8 pr-3 text-xs outline-none focus:border-[#5b5ce6]"
              />
            </div>
          </div>

          <div className="max-h-[420px] overflow-y-auto p-2 space-y-3">
            {/* Section 1: Instant Ready Local Profiles */}
            {filteredProfiles.length > 0 && (
              <div>
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-[#8b91a0]">
                  ZOONIE Instant Modes (Ready Offline)
                </p>
                <div className="space-y-0.5">
                  {filteredProfiles.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onSelect(p.id);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition cursor-pointer ${
                        activeModel === p.id
                          ? "bg-[#5b5ce6]/12"
                          : "hover:bg-[#f3f4f6] dark:hover:bg-white/6"
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#f8f9fc] dark:bg-white/6">
                          {profileIcon(p.id)}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{p.name}</p>
                          <p className="text-[11px] text-[#5a5f6d] dark:text-[#9ca3af] truncate">
                            {p.subtitle}
                          </p>
                        </div>
                      </div>
                      {activeModel === p.id ? (
                        <Check className="h-4 w-4 shrink-0 text-[#5b5ce6]" />
                      ) : (
                        <span className="shrink-0 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Ready
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Section 2: Installed Ollama Models */}
            {filteredInstalled.length > 0 && (
              <div>
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-[#8b91a0]">
                  Installed Local Models (Offline Cached)
                </p>
                <div className="space-y-0.5">
                  {filteredInstalled.map((m) => (
                    <button
                      key={m.name}
                      type="button"
                      onClick={() => {
                        onSelect(m.name);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition cursor-pointer ${
                        activeModel === m.name
                          ? "bg-[#5b5ce6]/12"
                          : "hover:bg-[#f3f4f6] dark:hover:bg-white/6"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold truncate">{m.name}</p>
                        <p className="text-[11px] text-[#5a5f6d] dark:text-[#9ca3af]">
                          {m.parameter_size || m.family} • {m.quantization}
                        </p>
                      </div>
                      {activeModel === m.name ? (
                        <Check className="h-4 w-4 shrink-0 text-[#5b5ce6]" />
                      ) : (
                        <span className="shrink-0 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Offline
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Section 2B: On-Device Mobile & Browser Offline Models (WebGPU / WASM — 100% Free & Offline!) */}
            {filteredMobileModels.length > 0 && (
              <div>
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-[#8b91a0] flex items-center gap-1">
                  <Smartphone className="h-3 w-3 text-emerald-500" />
                  On-Device Phone &amp; Browser Models (Free Offline)
                </p>
                <div className="space-y-0.5">
                  {filteredMobileModels.map((m) => {
                    const isCached = cachedMobileSet.has(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          onSelect(m.id);
                          setOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition cursor-pointer ${
                          activeModel === m.id
                            ? "bg-[#5b5ce6]/12"
                            : "hover:bg-[#f3f4f6] dark:hover:bg-white/6"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold truncate">{m.label}</span>
                            <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300">
                              {m.sizeLabel}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#5a5f6d] dark:text-[#9ca3af] truncate">
                            {m.description}
                          </p>
                        </div>
                        {activeModel === m.id ? (
                          <Check className="h-4 w-4 shrink-0 text-[#5b5ce6]" />
                        ) : (
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              isCached
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : "bg-[#5b5ce6]/10 text-[#5b5ce6]"
                            }`}
                          >
                            {isCached ? "Offline Ready" : "On-Device"}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Section 3: Direct Auto-Connect Open-Source Models */}
            {filteredCatalog.length > 0 && (
              <div>
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-[#8b91a0]">
                  Direct Connect Models (Auto-Sync on 1st Use)
                </p>
                <div className="space-y-0.5">
                  {filteredCatalog.map((m) => (
                    <button
                      key={m.name}
                      type="button"
                      onClick={() => {
                        onSelect(m.name);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition cursor-pointer ${
                        activeModel === m.name
                          ? "bg-[#5b5ce6]/12"
                          : "hover:bg-[#f3f4f6] dark:hover:bg-white/6"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold truncate">{m.name}</span>
                          <span className="rounded bg-[#5b5ce6]/10 px-1.5 py-0.5 text-[9px] font-semibold text-[#5b5ce6]">
                            {m.category}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5a5f6d] dark:text-[#9ca3af] truncate">
                          {m.description}
                        </p>
                      </div>
                      {activeModel === m.name ? (
                        <Check className="h-4 w-4 shrink-0 text-[#5b5ce6]" />
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[#5b5ce6]/30 px-2 py-0.5 text-[10px] font-medium text-[#5b5ce6]">
                          <Zap className="h-2.5 w-2.5" /> Direct
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
