"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Clapperboard, Download, Film, Loader2, Sparkles, Trash2 } from "lucide-react";
import { API_BASE, apiFetch, getStoredToken } from "@/lib/api";

interface GalleryVideo {
  id: string;
  filename: string;
  url: string;
  prompt: string;
  engine: string;
  width: number;
  height: number;
  duration_sec: number;
  scenes: Array<{ title: string; caption: string; visual: string }>;
  created_at: string;
}

interface GalleryImage {
  id: string;
  filename: string;
  url: string;
  prompt: string;
}

export function VideoStudioWorkspace({
  initialImageFilename,
}: {
  initialImageFilename?: string | null;
}) {
  const [videos, setVideos] = useState<GalleryVideo[]>([]);
  const [images, setImages] = useState<GalleryImage[]>([]);
  const [selectedImages, setSelectedImages] = useState<string[]>(
    initialImageFilename ? [initialImageFilename] : []
  );

  const [prompt, setPrompt] = useState("");
  const [scenesCount, setScenesCount] = useState(3);
  const [durationSec, setDurationSec] = useState(9);
  const [aspect, setAspect] = useState("16:9");
  const [useWeb, setUseWeb] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  const loadAll = useCallback(async () => {
    const [vRes, iRes] = await Promise.all([
      apiFetch<{ items: GalleryVideo[] }>("/api/media/gallery/videos"),
      apiFetch<{ items: GalleryImage[] }>("/api/media/gallery/images"),
    ]);
    setVideos(vRes.items);
    setImages(iRes.items.filter((i) => !i.filename.endsWith(".svg")));
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (initialImageFilename) {
      setSelectedImages((prev) =>
        prev.includes(initialImageFilename) ? prev : [...prev, initialImageFilename]
      );
    }
  }, [initialImageFilename]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || generating) return;
    setGenerating(true);
    setError("");
    try {
      await apiFetch("/api/media/videos/generate", {
        method: "POST",
        body: JSON.stringify({
          prompt: prompt.trim(),
          scenes_count: scenesCount,
          duration_sec: durationSec,
          aspect,
          image_filenames: selectedImages,
          use_web: useWeb,
        }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Video rendering failed.");
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/api/media/file/videos/${id}`, { method: "DELETE" });
    await loadAll();
  };

  const mediaSrc = (url: string) => {
    const tok = getStoredToken();
    return `${API_BASE}${url}${tok ? `?token=${encodeURIComponent(tok)}` : ""}`;
  };

  return (
    <div className="h-full overflow-y-auto bg-[#f8f9fc] dark:bg-[#0f1015] p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight">AI Video Studio</h1>
              <span className="rounded-full bg-[#5b5ce6]/12 px-2.5 py-0.5 text-xs font-semibold text-[#5b5ce6]">
                Real Free H.264 MP4
              </span>
            </div>
            <p className="text-sm text-[#5a5f6d] dark:text-[#9ca3af] mt-0.5">
              Generates real 24fps H.264 MP4 cinematic videos with free online FLUX AI scenes, smooth Ken Burns camera motion &amp; crossfades (with automatic offline fallback).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-6">
          {/* Controls */}
          <form
            onSubmit={handleGenerate}
            className="rounded-3xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#171921] p-5 space-y-4 h-fit shadow-sm"
          >
            <div>
              <label className="block text-xs font-semibold mb-1.5">Video Concept / Storyboard Prompt</label>
              <textarea
                rows={4}
                required
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="A sleek product launch trailer introducing ZOONIE, an infinite offline AI assistant living privately on your desk..."
                className="w-full rounded-2xl border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] p-3 text-sm outline-none focus:border-[#5b5ce6]"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="block font-medium mb-1">Scenes</label>
                <select
                  value={scenesCount}
                  onChange={(e) => setScenesCount(Number(e.target.value))}
                  className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] px-2"
                >
                  {[2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n} scenes
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Duration</label>
                <select
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] px-2"
                >
                  {[4, 6, 8, 10, 12].map((s) => (
                    <option key={s} value={s}>
                      {s}s
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Aspect</label>
                <select
                  value={aspect}
                  onChange={(e) => setAspect(e.target.value)}
                  className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] px-2"
                >
                  <option value="16:9">16:9 Wide</option>
                  <option value="1:1">1:1 Square</option>
                  <option value="9:16">9:16 Reel</option>
                </select>
              </div>
            </div>

            {images.length > 0 && (
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#5a5f6d] dark:text-[#9ca3af]">
                  Animate Local Gallery Frames (optional Ken Burns motion)
                </label>
                <div className="flex flex-wrap gap-2">
                  {images.slice(0, 6).map((img) => {
                    const checked = selectedImages.includes(img.filename);
                    const mediaSrc = (url: string) => {
    const tok = getStoredToken();
    return `${API_BASE}${url}${tok ? `?token=${encodeURIComponent(tok)}` : ""}`;
  };

  return (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() =>
                          setSelectedImages((prev) =>
                            checked ? prev.filter((x) => x !== img.filename) : [...prev, img.filename]
                          )
                        }
                        className={`overflow-hidden rounded-xl border-2 h-14 w-14 cursor-pointer ${
                          checked ? "border-[#5b5ce6]" : "border-transparent opacity-70"
                        }`}
                      >
                        <img
                          src={mediaSrc(img.url)}
                          alt={img.prompt}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-[#5a5f6d] dark:text-[#9ca3af] cursor-pointer">
              <input
                type="checkbox"
                checked={useWeb}
                onChange={(e) => setUseWeb(e.target.checked)}
                className="h-4 w-4 accent-[#5b5ce6]"
              />
              <span>Use free online Web FLUX AI scenes when connected (real cinematic visuals)</span>
            </label>

            {error && <p className="text-xs text-red-500">{error}</p>}

            <button
              type="submit"
              disabled={generating || !prompt.trim()}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-[#5b5ce6] text-sm font-medium text-white shadow-sm hover:bg-[#4a4bd4] disabled:opacity-50 cursor-pointer"
            >
              {generating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Directing &amp; Rendering Locally...
                </>
              ) : (
                <>
                  <Clapperboard className="h-4 w-4" /> Generate Offline Video
                </>
              )}
            </button>

            <p className="text-[11px] text-[#8b91a0] leading-relaxed">
              Want neural diffusion video (Wan2.1 / AnimateDiff / ModelScope)? Run ComfyUI locally on port <code className="font-mono">8188</code> or install PyTorch Diffusers into <code className="font-mono">backend/.venv</code>.
            </p>
          </form>

          {/* Video Showcase */}
          <div className="space-y-4">
            {videos.length === 0 ? (
              <div className="flex min-h-[380px] flex-col items-center justify-center rounded-3xl border border-dashed border-[#d1d5db] dark:border-white/15 bg-white/50 dark:bg-[#171921]/50 p-10 text-center">
                <Film className="h-10 w-10 text-[#5b5ce6]/50 mb-3" />
                <p className="text-sm font-semibold">No offline videos generated yet</p>
                <p className="mt-1 max-w-sm text-xs text-[#5a5f6d] dark:text-[#9ca3af]">
                  Enter a storyboard idea on the left and ZOONIE will script scenes with your local LLM and render an animated motion reel locally.
                </p>
              </div>
            ) : (
              videos.map((v) => (
                <div
                  key={v.id}
                  className="overflow-hidden rounded-3xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#171921] shadow-sm"
                >
                  <div className="bg-[#0b0d12] flex justify-center">
                    {v.filename.toLowerCase().endsWith(".mp4") ||
                    v.filename.toLowerCase().endsWith(".webm") ? (
                      <video
                        src={mediaSrc(v.url)}
                        controls
                        autoPlay
                        loop
                        muted
                        playsInline
                        className="max-h-[400px] w-full object-contain bg-black"
                      />
                    ) : (
                      <img
                        src={mediaSrc(v.url)}
                        alt={v.prompt}
                        className="max-h-[360px] w-auto object-contain"
                      />
                    )}
                  </div>
                  <div className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold">{v.prompt}</p>
                        <p className="text-[11px] text-[#8b91a0] mt-0.5">
                          {v.engine} • {v.width}×{v.height} • {v.duration_sec}s
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <a
                          href={mediaSrc(v.url)}
                          download={v.filename}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#e5e7eb] dark:border-white/12 px-3 py-1.5 text-xs font-medium hover:bg-[#f3f4f6] dark:hover:bg-white/6"
                        >
                          <Download className="h-3.5 w-3.5" /> Download
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleDelete(v.id)}
                          className="rounded-xl p-1.5 text-[#8b91a0] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {v.scenes && v.scenes.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        {v.scenes.map((sc, idx) => (
                          <div
                            key={idx}
                            className="rounded-xl bg-[#f8f9fc] dark:bg-[#0f1015] p-2.5 text-xs"
                          >
                            <p className="font-semibold text-[#5b5ce6] flex items-center gap-1">
                              <Sparkles className="h-3 w-3" /> Scene {idx + 1}: {sc.title}
                            </p>
                            <p className="mt-0.5 text-[#5a5f6d] dark:text-[#9ca3af]">{sc.caption}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
