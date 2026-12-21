"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import { API_BASE, apiFetch, getStoredToken } from "@/lib/api";

interface GalleryImage {
  id: string;
  filename: string;
  url: string;
  prompt: string;
  engine: string;
  width: number;
  height: number;
  style: string;
  created_at: string;
}

interface MediaStatus {
  engines: {
    web_flux?: { available: boolean; label: string };
    ollama_svg: { available: boolean; label: string };
    ollama_image: { available: boolean; models: string[]; label: string };
    a1111: { available: boolean; url: string; label: string };
    comfyui: { available: boolean; url: string; label: string };
    diffusers: { available: boolean; cuda_available: boolean; gpu_name: string | null; label: string };
  };
}

const STYLES = ["Cinematic", "Minimal Flat", "Cyberpunk", "Architectural", "Isometric 3D", "Illustration"];

export function ImageStudioWorkspace({
  onAnimateInVideo,
}: {
  onAnimateInVideo?: (filename: string) => void;
}) {
  const [status, setStatus] = useState<MediaStatus | null>(null);
  const [gallery, setGallery] = useState<GalleryImage[]>([]);
  const [prompt, setPrompt] = useState("");
  const [negativePrompt, setNegativePrompt] = useState("");
  const [engine, setEngine] = useState("auto");
  const [style, setStyle] = useState("Cinematic");
  const [size, setSize] = useState("512x512");
  const [steps, setSteps] = useState(4);

  const [generating, setGenerating] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [error, setError] = useState("");
  const [token, setToken] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [st, gal] = await Promise.all([
      apiFetch<MediaStatus>("/api/media/status"),
      apiFetch<{ items: GalleryImage[] }>("/api/media/gallery/images"),
    ]);
    setStatus(st);
    setGallery(gal.items);
    setToken(getStoredToken());
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleEnhance = async () => {
    if (!prompt.trim() || enhancing) return;
    setEnhancing(true);
    setError("");
    try {
      const res = await apiFetch<{ enhanced_prompt: string }>("/api/media/enhance-prompt", {
        method: "POST",
        body: JSON.stringify({ prompt, kind: "image", style }),
      });
      if (res.enhanced_prompt) setPrompt(res.enhanced_prompt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Prompt enhancement failed.");
    } finally {
      setEnhancing(false);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || generating) return;
    setGenerating(true);
    setError("");
    const [w, h] = size.split("x").map(Number);
    try {
      await apiFetch("/api/media/images/generate", {
        method: "POST",
        body: JSON.stringify({
          prompt: prompt.trim(),
          negative_prompt: negativePrompt.trim(),
          engine,
          style,
          width: w || 512,
          height: h || 512,
          steps,
        }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Image generation failed.");
    } finally {
      setGenerating(false);
    }
  };

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    await apiFetch("/api/media/images/upload", { method: "POST", body: fd });
    await loadAll();
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/api/media/file/images/${id}`, { method: "DELETE" });
    await loadAll();
  };

  const mediaSrc = (url: string) =>
    `${API_BASE}${url}${token ? `?token=${encodeURIComponent(token)}` : ""}`;

  return (
    <div className="h-full overflow-y-auto bg-[#f8f9fc] dark:bg-[#0f1015] p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight">Offline Image Studio</h1>
              <span className="rounded-full bg-[#5b5ce6]/12 px-2.5 py-0.5 text-xs font-semibold text-[#5b5ce6]">
                100% Free &amp; Local
              </span>
            </div>
            <p className="text-sm text-[#5a5f6d] dark:text-[#9ca3af] mt-0.5">
              Generate images locally via Ollama Native Image models, Stable Diffusion / SDXL-Turbo, Automatic1111, or instant Local Vector SVG.
            </p>
          </div>
          <label className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#e5e7eb] dark:border-white/12 bg-white dark:bg-[#171921] px-4 text-xs font-medium hover:border-[#5b5ce6] cursor-pointer">
            <Upload className="h-4 w-4 text-[#5b5ce6]" /> Upload Reference Image
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => void handleUpload(e.target.files?.[0])}
            />
          </label>
        </div>

        {/* Live Local Engine Status Pills */}
        {status && (
          <div className="flex flex-wrap gap-2 text-xs">
            {[
              { ok: Boolean(status.engines.web_flux?.available), name: "Web FLUX (Free Online)" },
              { ok: status.engines.ollama_svg.available, name: "Local Vector/SVG (Offline)" },
              { ok: status.engines.ollama_image.available, name: "Ollama Native Image (x/z-image-turbo)" },
              { ok: status.engines.diffusers.available, name: "PyTorch Diffusers (SDXL-Turbo / SD 1.5)" },
              { ok: status.engines.a1111.available, name: "Automatic1111 / Forge (:7860)" },
              { ok: status.engines.comfyui.available, name: "ComfyUI (:8188)" },
            ].map((eng) => (
              <span
                key={eng.name}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium ${
                  eng.ok
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#171921] text-[#8b91a0]"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${eng.ok ? "bg-emerald-500" : "bg-[#8b91a0]"}`} />
                {eng.name}
              </span>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-6">
          {/* Controls Panel */}
          <form
            onSubmit={handleGenerate}
            className="rounded-3xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#171921] p-5 space-y-4 h-fit shadow-sm"
          >
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold">Image Prompt</label>
                <button
                  type="button"
                  disabled={!prompt.trim() || enhancing}
                  onClick={() => void handleEnhance()}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5b5ce6] hover:underline disabled:opacity-45 cursor-pointer"
                >
                  {enhancing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wand2 className="h-3 w-3" />}
                  AI Enhance
                </button>
              </div>
              <textarea
                rows={4}
                required
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Futuristic minimalist glass observatory floating above misty neon pine mountains at twilight..."
                className="w-full rounded-2xl border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] p-3 text-sm outline-none focus:border-[#5b5ce6]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5a5f6d] dark:text-[#9ca3af] mb-1.5">
                Style Preset
              </label>
              <div className="flex flex-wrap gap-1.5">
                {STYLES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStyle(s)}
                    className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer transition ${
                      style === s
                        ? "bg-[#5b5ce6] text-white"
                        : "border border-[#e5e7eb] dark:border-white/12 text-[#5a5f6d] dark:text-[#a1a7b5]"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Local Engine</label>
                <select
                  value={engine}
                  onChange={(e) => setEngine(e.target.value)}
                  className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] px-2.5 outline-none"
                >
                  <option value="auto">Auto (Web FLUX when online, Local offline)</option>
                  <option value="web-flux">Web FLUX (Free Online Photorealistic)</option>
                  <option value="ollama-svg">Local Vector SVG (100% Offline)</option>
                  <option value="ollama">Ollama Image (x/z-image-turbo)</option>
                  <option value="diffusers">Local Diffusers (SDXL-Turbo)</option>
                  <option value="a1111">Automatic1111 / Forge</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Resolution</label>
                <select
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                  className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] px-2.5 outline-none"
                >
                  <option value="512x512">512 × 512 (Square)</option>
                  <option value="768x512">768 × 512 (Landscape)</option>
                  <option value="512x768">512 × 768 (Portrait)</option>
                  <option value="1024x1024">1024 × 1024 (HD)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Steps ({steps})</label>
                <input
                  type="range"
                  min={1}
                  max={30}
                  value={steps}
                  onChange={(e) => setSteps(Number(e.target.value))}
                  className="w-full accent-[#5b5ce6]"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Negative Prompt</label>
                <input
                  value={negativePrompt}
                  onChange={(e) => setNegativePrompt(e.target.value)}
                  placeholder="blurry, distorted"
                  className="h-8 w-full rounded-xl border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] px-2.5 outline-none"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={generating || !prompt.trim()}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-[#5b5ce6] text-sm font-medium text-white shadow-sm hover:bg-[#4a4bd4] disabled:opacity-50 cursor-pointer"
            >
              {generating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Generating Locally...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" /> Generate Offline Image
                </>
              )}
            </button>

            <div className="rounded-2xl bg-[#f8f9fc] dark:bg-[#0f1015] p-3 text-[11px] text-[#5a5f6d] dark:text-[#9ca3af] space-y-1">
              <p className="font-semibold text-[#111217] dark:text-white flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#5b5ce6]" /> Free Photorealistic Setup (4GB GPU):
              </p>
              <p>Run <code className="font-mono">ollama pull x/z-image-turbo</code> in Models or launch Automatic1111/Forge locally on port <code className="font-mono">7860</code>.</p>
            </div>
          </form>

          {/* Local Gallery */}
          <div>
            {gallery.length === 0 ? (
              <div className="flex min-h-[380px] flex-col items-center justify-center rounded-3xl border border-dashed border-[#d1d5db] dark:border-white/15 bg-white/50 dark:bg-[#171921]/50 p-10 text-center">
                <ImageIcon className="h-10 w-10 text-[#5b5ce6]/50 mb-3" />
                <p className="text-sm font-semibold">Your Offline Image Gallery is empty</p>
                <p className="mt-1 max-w-sm text-xs text-[#5a5f6d] dark:text-[#9ca3af]">
                  Describe any scene, logo, diagram, or illustration on the left and generate it 100% locally.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {gallery.map((item) => (
                  <div
                    key={item.id}
                    className="group overflow-hidden rounded-3xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#171921] shadow-sm transition hover:shadow-md"
                  >
                    <div className="aspect-square w-full bg-[#0f1015] flex items-center justify-center overflow-hidden">
                      <img
                        src={mediaSrc(item.url)}
                        alt={item.prompt}
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div className="p-4 space-y-2">
                      <p className="line-clamp-2 text-xs font-medium">{item.prompt}</p>
                      <div className="flex items-center justify-between text-[11px] text-[#8b91a0]">
                        <span className="truncate">{item.engine}</span>
                        <span>{item.width}×{item.height}</span>
                      </div>
                      <div className="flex items-center gap-1.5 pt-1">
                        <a
                          href={mediaSrc(item.url)}
                          download={item.filename}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-[#e5e7eb] dark:border-white/12 py-1.5 text-xs font-medium hover:bg-[#f3f4f6] dark:hover:bg-white/6"
                        >
                          <Download className="h-3.5 w-3.5" /> Download
                        </a>
                        {onAnimateInVideo && !item.filename.endsWith(".svg") && (
                          <button
                            type="button"
                            onClick={() => onAnimateInVideo(item.filename)}
                            className="inline-flex items-center gap-1 rounded-xl bg-[#5b5ce6]/12 px-2.5 py-1.5 text-xs font-medium text-[#5b5ce6] hover:bg-[#5b5ce6]/20 cursor-pointer"
                          >
                            <Film className="h-3.5 w-3.5" /> Animate
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDelete(item.id)}
                          className="rounded-xl p-1.5 text-[#8b91a0] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
