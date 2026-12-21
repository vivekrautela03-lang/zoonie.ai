"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Cpu,
  Download,
  HardDrive,
  Loader2,
  RefreshCw,
  Save,
  Sliders,
  Smartphone,
  Trash2,
} from "lucide-react";
import { apiFetch, streamSSE } from "@/lib/api";
import {
  MOBILE_OFFLINE_MODELS,
  checkWebGPUSupport,
  deleteMobileModelCache,
  detectCachedMobileModels,
  getLoadedMobileModel,
  loadMobileModel,
} from "@/lib/mobileLocalAI";
import type { CatalogModel, InstalledModel, ModelPreferences } from "@/lib/types";

interface ModelManagerProps {
  runtime: { running: boolean; version: string | null; url: string; error?: string };
  installed: InstalledModel[];
  available: CatalogModel[];
  preferences: ModelPreferences;
  onRefresh: () => Promise<void>;
  onUseInChat?: (modelName: string) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes) return "—";
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(2)} GB` : `${(bytes / 1024 ** 2).toFixed(0)} MB`;
}

export function ModelManagerWorkspace({
  runtime,
  installed,
  available,
  preferences,
  onRefresh,
  onUseInChat,
}: ModelManagerProps) {
  const [customModel, setCustomModel] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [pullingName, setPullingName] = useState<string | null>(null);
  const [pullStatus, setPullStatus] = useState("");
  const [pullPercent, setPullPercent] = useState<number>(0);
  const [error, setError] = useState("");

  const [prefs, setPrefs] = useState<ModelPreferences>(preferences);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  // On-Device Mobile & Browser Offline AI state (WebGPU + CPU WASM)
  const [gpuInfo, setGpuInfo] = useState<{ supported: boolean; adapterName?: string }>({ supported: false });
  const [cachedMobileIds, setCachedMobileIds] = useState<string[]>([]);
  const [loadingMobileId, setLoadingMobileId] = useState<string | null>(null);
  const [mobileProgress, setMobileProgress] = useState<{ percent: number; text: string }>({ percent: 0, text: "" });
  const [activeLoadedMobile, setActiveLoadedMobile] = useState<string | null>(null);

  useEffect(() => {
    void checkWebGPUSupport().then(setGpuInfo);
    void detectCachedMobileModels().then(setCachedMobileIds);
    const loaded = getLoadedMobileModel();
    if (loaded) setActiveLoadedMobile(loaded.modelId);
  }, []);

  const handleLoadMobileModel = async (id: string) => {
    if (loadingMobileId) return;
    setLoadingMobileId(id);
    setMobileProgress({ percent: 2, text: "Preparing on-device cache..." });
    setError("");
    try {
      const res = await loadMobileModel(id, (info) => {
        setMobileProgress({ percent: info.percent, text: info.text });
      });
      setActiveLoadedMobile(res.modelId);
      const updated = await detectCachedMobileModels();
      setCachedMobileIds(updated);
      onUseInChat?.(res.modelId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load on-device model.");
    } finally {
      setLoadingMobileId(null);
    }
  };

  const handleDeleteMobileModel = async (id: string) => {
    await deleteMobileModelCache(id);
    setCachedMobileIds((prev) => prev.filter((x) => x !== id));
    if (activeLoadedMobile === id) setActiveLoadedMobile(null);
  };

  const handlePull = async (name: string) => {
    const target = name.trim();
    if (!target || pullingName) return;
    setPullingName(target);
    setPullStatus("Connecting to Ollama...");
    setPullPercent(0);
    setError("");
    try {
      await streamSSE("/api/models/pull", { name: target }, (evt) => {
        if (evt.error) {
          setError(String(evt.error));
          return;
        }
        if (typeof evt.status === "string") setPullStatus(evt.status);
        if (typeof evt.completed === "number" && typeof evt.total === "number" && evt.total > 0) {
          setPullPercent(Math.round((evt.completed / evt.total) * 100));
        }
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed.");
    } finally {
      setPullingName(null);
      setCustomModel("");
    }
  };

  const handleDelete = async (name: string) => {
    setError("");
    try {
      await apiFetch(`/api/models/${encodeURIComponent(name)}`, { method: "DELETE" });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete model.");
    }
  };

  const handleSetDefault = async (name: string, isEmbed: boolean) => {
    const update = isEmbed ? { embedding_model: name } : { default_model: name };
    await apiFetch("/api/models/preferences", {
      method: "PUT",
      body: JSON.stringify(update),
    });
    setPrefs((p) => ({ ...p, ...update }));
    await onRefresh();
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      await apiFetch("/api/models/preferences", {
        method: "PUT",
        body: JSON.stringify(prefs),
      });
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2000);
      await onRefresh();
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#fafafb] dark:bg-[#141519] p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Local AI Model Manager</h1>
            <p className="text-sm text-[#5a5f6d] dark:text-[#a1a7b5]">
              Discover, install, switch, and tune local models via Ollama. Models run 100% offline once downloaded.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border ${
                runtime.running
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  runtime.running ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              {runtime.running ? `Ollama v${runtime.version}` : "Ollama Offline"}
            </span>
            <button
              type="button"
              onClick={() => void onRefresh()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#1b1d23] px-3 py-1.5 text-xs font-medium hover:bg-[#f3f4f6] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-red-500/30 bg-red-500/8 p-4 text-xs text-red-700 dark:text-red-300">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Active Pull Progress Bar */}
        {pullingName && (
          <div className="rounded-2xl border border-[#5b5ce6]/35 bg-[#5b5ce6]/6 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-2 text-[#5b5ce6]">
                <Loader2 className="h-4 w-4 animate-spin" />
                Downloading {pullingName}
              </span>
              <span>{pullPercent}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#e5e7eb] dark:bg-white/10">
              <div
                className="h-full rounded-full bg-[#5b5ce6] transition-all duration-300"
                style={{ width: `${Math.max(5, pullPercent)}%` }}
              />
            </div>
            <p className="text-[11px] text-[#5a5f6d] dark:text-[#a1a7b5]">{pullStatus}</p>
          </div>
        )}

        {/* On-Device Phone & Browser Offline Models (WebGPU + Universal WASM CPU — 100% Free & Offline!) */}
        <section className="rounded-2xl border border-emerald-500/25 bg-white dark:bg-[#1b1d23] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <h2 className="text-sm font-semibold">
                  On-Device Phone &amp; Browser Models (100% Offline &amp; Free)
                </h2>
              </div>
              <p className="mt-1 text-xs text-[#5a5f6d] dark:text-[#a1a7b5]">
                Downloads once directly into your phone or browser cache — runs offline even in Airplane Mode with zero server or API keys.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {gpuInfo.supported
                ? `WebGPU Ready (${gpuInfo.adapterName || "Device GPU"})`
                : "Universal CPU WebAssembly Mode"}
            </span>
          </div>

          {loadingMobileId && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Caching on device...
                </span>
                <span>{mobileProgress.percent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${Math.max(4, mobileProgress.percent)}%` }}
                />
              </div>
              <p className="text-[11px] text-[#5a5f6d] dark:text-[#a1a7b5]">{mobileProgress.text}</p>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {MOBILE_OFFLINE_MODELS.map((m) => {
              const isCached = cachedMobileIds.includes(m.id);
              const isLoaded = activeLoadedMobile === m.id;
              return (
                <div
                  key={m.id}
                  className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 ${
                    isLoaded
                      ? "border-emerald-500 bg-emerald-500/5"
                      : "border-[#e5e7eb] dark:border-white/10 bg-[#fafafb] dark:bg-[#141519]"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold">{m.label}</p>
                        <p className="mt-0.5 text-[10.5px] text-[#8b91a0]">
                          {m.category} · {m.sizeLabel} · ~{m.ramGb}GB RAM
                        </p>
                      </div>
                      {isCached && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteMobileModel(m.id)}
                          title="Clear cached weights from device"
                          className="rounded-md p-1 text-[#8b91a0] hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="mt-2 text-[11px] text-[#5a5f6d] dark:text-[#a1a7b5] leading-relaxed">
                      {m.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(loadingMobileId)}
                      onClick={() => void handleLoadMobileModel(m.id)}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 ${
                        isLoaded
                          ? "bg-emerald-600 text-white"
                          : isCached
                            ? "bg-[#111217] dark:bg-white text-white dark:text-[#111217]"
                            : "border border-[#d1d5db] dark:border-white/15 bg-white dark:bg-[#1b1d23] hover:border-[#5b5ce6]"
                      }`}
                    >
                      {isLoaded ? (
                        <>
                          <Check className="h-3 w-3" /> Loaded · Use in Chat
                        </>
                      ) : isCached ? (
                        <>Offline Ready · Open</>
                      ) : (
                        <>
                          <Download className="h-3 w-3" /> Download Offline
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Installed Models (Dynamically Discovered) */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#5a5f6d] dark:text-[#a1a7b5]">
            Installed Local Models ({installed.length})
          </h2>
          {installed.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#d1d5db] dark:border-white/15 bg-white dark:bg-[#1b1d23] p-8 text-center text-sm text-[#5a5f6d] dark:text-[#a1a7b5]">
              {runtime.running
                ? "No local models discovered in Ollama yet. Pull a model from the catalog below or run `ollama pull llama3.2:3b`."
                : "Ollama is not running on 127.0.0.1:11434. Start Ollama to discover installed local models."}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {installed.map((m) => {
                const isDefault = m.is_embedding_model
                  ? preferences.embedding_model === m.name
                  : preferences.default_model === m.name;
                return (
                  <div
                    key={m.name}
                    className={`rounded-2xl border bg-white dark:bg-[#1b1d23] p-4 flex flex-col justify-between gap-3 ${
                      isDefault
                        ? "border-[#5b5ce6] ring-1 ring-[#5b5ce6]/20"
                        : "border-[#e5e7eb] dark:border-white/10"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Cpu className="h-4 w-4 text-[#5b5ce6]" />
                          <h3 className="font-mono text-sm font-semibold">{m.name}</h3>
                          {isDefault && (
                            <span className="rounded-full bg-[#5b5ce6]/12 px-2 py-0.5 text-[10px] font-semibold text-[#5b5ce6]">
                              Default
                            </span>
                          )}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-[#5a5f6d] dark:text-[#a1a7b5]">
                          <span className="rounded bg-[#f3f4f6] dark:bg-white/8 px-2 py-0.5">
                            {formatBytes(m.size_bytes)}
                          </span>
                          <span className="rounded bg-[#f3f4f6] dark:bg-white/8 px-2 py-0.5">
                            Quant: {m.quantization}
                          </span>
                          {m.context_length && (
                            <span className="rounded bg-[#f3f4f6] dark:bg-white/8 px-2 py-0.5">
                              Ctx: {m.context_length.toLocaleString()}
                            </span>
                          )}
                          <span className="rounded bg-[#f3f4f6] dark:bg-white/8 px-2 py-0.5">
                            Est. RAM: ~{m.ram_gb} GB
                          </span>
                          <span className="rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2 py-0.5">
                            {m.runtime_status}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDelete(m.name)}
                        title="Remove model from local disk"
                        className="rounded-lg p-1.5 text-[#8b91a0] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between border-t border-[#e5e7eb]/70 dark:border-white/8 pt-2.5">
                      <span className="text-[11px] text-[#8b91a0]">
                        {m.is_embedding_model ? "Embedding Model" : "Chat / Generation Model"}
                      </span>
                      {!isDefault && (
                        <button
                          type="button"
                          onClick={() => void handleSetDefault(m.name, m.is_embedding_model)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#111217] dark:bg-white px-3 py-1 text-xs font-medium text-white dark:text-[#111217] cursor-pointer"
                        >
                          <Check className="h-3 w-3" /> Set Default
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Custom Pull Input + Curated Catalog */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#5a5f6d] dark:text-[#a1a7b5]">
                Available Models to Download (Internet required once)
              </h2>
            </div>
            <div className="flex gap-2">
              <input
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="Pull any Ollama tag (e.g. llama3.2:1b)"
                className="h-9 w-64 rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#1b1d23] px-3 text-xs outline-none focus:border-[#5b5ce6]"
              />
              <button
                type="button"
                disabled={!customModel.trim() || Boolean(pullingName)}
                onClick={() => void handlePull(customModel)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#5b5ce6] px-3.5 text-xs font-medium text-white disabled:opacity-45 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" /> Pull
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {["All", "Agentic Coding", "Reasoning", "General Purpose", "Vision", "Image Generation", "Embeddings"].map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
                    selectedCategory === cat
                      ? "bg-[#5b5ce6] text-white"
                      : "border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#1b1d23] text-[#5a5f6d] dark:text-[#a1a7b5] hover:border-[#5b5ce6]"
                  }`}
                >
                  {cat}
                </button>
              )
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {available
              .filter((m) => selectedCategory === "All" || m.category === selectedCategory)
              .map((m) => (
              <div
                key={m.name}
                className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-[#5b5ce6]/10 px-2 py-0.5 text-[10px] font-semibold text-[#5b5ce6]">
                      {m.category}
                    </span>
                    <span className="text-[11px] font-mono text-[#8b91a0]">{m.size_label}</span>
                  </div>
                  <h3 className="mt-2 font-mono text-sm font-semibold">{m.name}</h3>
                  <p className="mt-1 text-xs text-[#5a5f6d] dark:text-[#a1a7b5] leading-relaxed">
                    {m.description}
                  </p>
                  <p className="mt-2 text-[11px] text-[#8b91a0] flex items-center gap-1">
                    <HardDrive className="h-3 w-3 shrink-0" />
                    <span>Min {m.ram_gb} GB RAM • {m.gpu_note}</span>
                  </p>
                </div>

                {m.is_installed ? (
                  <button
                    type="button"
                    onClick={() => onUseInChat?.(m.name)}
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-500/12 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" /> Connected • Use in Chat
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    {!m.is_embedding_model && onUseInChat && (
                      <button
                        type="button"
                        onClick={() => onUseInChat(m.name)}
                        className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-[#5b5ce6] py-2 text-xs font-medium text-white hover:bg-[#4a4bd4] cursor-pointer"
                      >
                        Use in Chat
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={Boolean(pullingName) || !runtime.running}
                      onClick={() => void handlePull(m.name)}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#e5e7eb] dark:border-white/15 px-3 py-2 text-xs font-medium hover:border-[#5b5ce6] hover:text-[#5b5ce6] disabled:opacity-45 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" /> Preload
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Model Inference Parameters */}
        <form
          onSubmit={handleSavePrefs}
          className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Sliders className="h-4 w-4 text-[#5b5ce6]" /> Default Inference Parameters
            </h2>
            {savedToast && (
              <span className="text-xs font-medium text-emerald-500">Saved locally</span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div>
              <label className="flex justify-between font-medium mb-1">
                <span>Temperature</span>
                <span className="font-mono">{prefs.temperature}</span>
              </label>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={prefs.temperature}
                onChange={(e) => setPrefs({ ...prefs, temperature: Number(e.target.value) })}
                className="w-full accent-[#5b5ce6]"
              />
            </div>

            <div>
              <label className="flex justify-between font-medium mb-1">
                <span>Top P</span>
                <span className="font-mono">{prefs.top_p}</span>
              </label>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={prefs.top_p}
                onChange={(e) => setPrefs({ ...prefs, top_p: Number(e.target.value) })}
                className="w-full accent-[#5b5ce6]"
              />
            </div>

            <div>
              <label className="block font-medium mb-1">Max Tokens</label>
              <input
                type="number"
                min={64}
                max={32768}
                value={prefs.max_tokens}
                onChange={(e) => setPrefs({ ...prefs, max_tokens: Number(e.target.value) })}
                className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3 outline-none"
              />
            </div>

            <div>
              <label className="block font-medium mb-1">Context Window</label>
              <input
                type="number"
                min={512}
                max={131072}
                value={prefs.context_length}
                onChange={(e) => setPrefs({ ...prefs, context_length: Number(e.target.value) })}
                className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Global System Prompt</label>
            <textarea
              rows={2}
              value={prefs.system_prompt}
              onChange={(e) => setPrefs({ ...prefs, system_prompt: e.target.value })}
              placeholder="Optional instructions prepended to your conversations..."
              className="w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] p-3 text-xs outline-none focus:border-[#5b5ce6]"
            />
          </div>

          <button
            type="submit"
            disabled={savingPrefs}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#111217] dark:bg-white px-4 py-2 text-xs font-medium text-white dark:text-[#111217] cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" /> Save Model Configuration
          </button>
        </form>
      </div>
    </div>
  );
}
