"use client";

import React, { useState } from "react";
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Film,
  Image as ImageIcon,
  Loader2,
  Play,
  Sparkles,
  Terminal,
} from "lucide-react";
import { apiFetch, getApiBase, getStoredToken } from "@/lib/api";
import type { ChatCodeCanvas, ChatMediaArtifact } from "@/lib/types";

function authedMediaUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  const tok = getStoredToken();
  return `${getApiBase()}${url}${tok ? `?token=${encodeURIComponent(tok)}` : ""}`;
}

export function InlineMediaCard({
  media,
  onAnimateInChat,
}: {
  media: ChatMediaArtifact;
  onAnimateInChat?: (filename: string, prompt: string) => void;
}) {
  const { kind, item } = media;
  const src = authedMediaUrl(item.url);

  if (kind === "image") {
    return (
      <div className="my-3 overflow-hidden rounded-2xl border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] shadow-xs">
        <div className="flex items-center justify-between border-b border-[#e5e7eb]/80 dark:border-white/10 px-3.5 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
            <ImageIcon className="h-3.5 w-3.5" />
            <span>{item.engine}</span>
          </span>
          <span className="font-mono text-[#8b91a0]">
            {item.width}×{item.height}
          </span>
        </div>

        <div className="flex max-h-[440px] w-full items-center justify-center bg-[#0d0e13] p-2">
          <img
            src={src}
            alt={item.prompt}
            className="max-h-[420px] w-auto rounded-xl object-contain"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
          <span className="truncate max-w-[260px] text-[#5a5f6d] dark:text-[#9ca3af]">
            {item.prompt}
          </span>
          <div className="flex items-center gap-2">
            {onAnimateInChat && !item.filename.endsWith(".svg") && (
              <button
                type="button"
                onClick={() => onAnimateInChat(item.filename, item.prompt)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#5b5ce6]/12 px-2.5 py-1 text-xs font-medium text-[#5b5ce6] hover:bg-[#5b5ce6]/20 cursor-pointer"
              >
                <Film className="h-3.5 w-3.5" /> Animate to Video
              </button>
            )}
            <a
              href={src}
              download={item.filename}
              className="inline-flex items-center gap-1 rounded-lg border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#171921] px-2.5 py-1 text-xs font-medium hover:border-[#5b5ce6]"
            >
              <Download className="h-3.5 w-3.5" /> Download
            </a>
          </div>
        </div>
      </div>
    );
  }

  // Video Artifact Card
  return (
    <div className="my-3 overflow-hidden rounded-2xl border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] shadow-xs">
      <div className="flex items-center justify-between border-b border-[#e5e7eb]/80 dark:border-white/10 px-3.5 py-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-purple-600 dark:text-purple-400">
          <Film className="h-3.5 w-3.5" />
          <span>{item.engine}</span>
        </span>
        <span className="font-mono text-[#8b91a0]">
          {item.width}×{item.height} • {item.duration_sec || 5}s
        </span>
      </div>

      <div className="flex w-full justify-center bg-[#0b0d12]">
        {item.filename.toLowerCase().endsWith(".mp4") ||
        item.filename.toLowerCase().endsWith(".webm") ? (
          <video
            src={src}
            controls
            autoPlay
            loop
            muted
            playsInline
            className="max-h-[420px] w-full object-contain bg-black"
          />
        ) : (
          <img
            src={src}
            alt={item.prompt}
            className="max-h-[360px] w-auto object-contain"
          />
        )}
      </div>

      {item.scenes && item.scenes.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 border-t border-[#e5e7eb]/70 dark:border-white/8 p-3 text-[11px]">
          {item.scenes.map((sc, idx) => (
            <div
              key={idx}
              className="rounded-xl bg-white dark:bg-[#171921] p-2.5 border border-[#e5e7eb]/60 dark:border-white/8"
            >
              <p className="font-semibold text-[#5b5ce6] flex items-center gap-1">
                <Sparkles className="h-3 w-3 shrink-0" /> {idx + 1}. {sc.title}
              </p>
              <p className="mt-0.5 text-[#5a5f6d] dark:text-[#9ca3af] line-clamp-2">
                {sc.caption}
              </p>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between border-t border-[#e5e7eb]/70 dark:border-white/8 px-3.5 py-2 text-xs">
        <span className="truncate max-w-[300px] text-[#5a5f6d] dark:text-[#9ca3af]">
          {item.prompt}
        </span>
        <a
          href={src}
          download={item.filename}
          className="inline-flex items-center gap-1 rounded-lg border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#171921] px-2.5 py-1 text-xs font-medium hover:border-[#5b5ce6]"
        >
          <Download className="h-3.5 w-3.5" /> Download Video
        </a>
      </div>
    </div>
  );
}

export function InlineCodeCanvas({
  canvas,
  onOpenCodeStudio,
}: {
  canvas: ChatCodeCanvas;
  onOpenCodeStudio?: () => void;
}) {
  const [activeIdx, setActiveIdx] = useState(0);
  const activeFile = canvas.files[activeIdx] || canvas.files[0];
  const isHtml = activeFile?.path.toLowerCase().endsWith(".html");
  const isRunnable =
    activeFile?.path.toLowerCase().endsWith(".py") ||
    activeFile?.path.toLowerCase().endsWith(".js");

  const [view, setView] = useState<"code" | "preview">(isHtml ? "preview" : "code");
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<{ exit_code: number; stdout: string; stderr: string } | null>(null);
  const [copied, setCopied] = useState(false);

  if (!activeFile) return null;

  const handleRun = async () => {
    setRunning(true);
    setOutput(null);
    try {
      const res = await apiFetch<{ exit_code: number; stdout: string; stderr: string }>(
        "/api/code-studio/run",
        {
          method: "POST",
          body: JSON.stringify({
            workspace: canvas.workspace,
            file_path: activeFile.path,
          }),
        }
      );
      setOutput(res);
    } catch (err) {
      setOutput({
        exit_code: 1,
        stdout: "",
        stderr: err instanceof Error ? err.message : "Execution failed.",
      });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="my-3.5 overflow-hidden rounded-2xl border border-[#5b5ce6]/30 bg-[#12141c] text-gray-100 shadow-sm">
      {/* Canvas Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/5 px-3.5 py-2 text-xs">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1 rounded-md bg-[#5b5ce6]/20 px-2 py-0.5 text-[11px] font-semibold text-indigo-300">
            <Code2 className="h-3.5 w-3.5" /> Interactive Code Canvas
          </span>
          {canvas.files.map((f, idx) => (
            <button
              key={f.path}
              type="button"
              onClick={() => {
                setActiveIdx(idx);
                setView(f.path.toLowerCase().endsWith(".html") ? "preview" : "code");
                setOutput(null);
              }}
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] transition cursor-pointer ${
                idx === activeIdx
                  ? "bg-white text-[#111217] font-semibold"
                  : "text-gray-300 hover:bg-white/10"
              }`}
            >
              {f.path}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {isHtml && (
            <button
              type="button"
              onClick={() => setView((v) => (v === "preview" ? "code" : "preview"))}
              className="inline-flex items-center gap-1 rounded-lg bg-[#5b5ce6] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#4a4bd4] cursor-pointer"
            >
              {view === "preview" ? (
                <>
                  <Code2 className="h-3 w-3" /> Code
                </>
              ) : (
                <>
                  <Eye className="h-3 w-3" /> Live Preview
                </>
              )}
            </button>
          )}

          {isRunnable && (
            <button
              type="button"
              disabled={running}
              onClick={() => void handleRun()}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              {running ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Play className="h-3 w-3 fill-current" />
              )}
              <span>Run Locally</span>
            </button>
          )}

          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(activeFile.content);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2 py-1 text-[11px] text-gray-200 hover:bg-white/10 cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>

          {onOpenCodeStudio && (
            <button
              type="button"
              onClick={onOpenCodeStudio}
              title="Open in full Code Studio IDE"
              className="hidden md:inline-flex items-center gap-1 rounded-lg border border-white/15 px-2 py-1 text-[11px] text-gray-200 hover:bg-white/10 cursor-pointer"
            >
              <ExternalLink className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Code or Live HTML Iframe Body */}
      {isHtml && view === "preview" ? (
        <iframe
          title={`Preview ${activeFile.path}`}
          sandbox="allow-scripts"
          srcDoc={activeFile.content}
          className="h-[340px] w-full bg-white"
        />
      ) : (
        <pre className="max-h-[340px] overflow-auto p-3.5 font-mono text-[12.5px] leading-relaxed text-gray-100">
          <code>{activeFile.content}</code>
        </pre>
      )}

      {/* Inline Local Terminal Output */}
      {output && (
        <div className="border-t border-white/10 bg-[#080a0f] px-3.5 py-2.5 font-mono text-xs">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] text-gray-400">
            <Terminal className="h-3.5 w-3.5" />
            <span>Local Output (exit {output.exit_code})</span>
          </div>
          {output.stdout && (
            <pre className="whitespace-pre-wrap text-emerald-300">{output.stdout}</pre>
          )}
          {output.stderr && (
            <pre className="whitespace-pre-wrap text-red-400">{output.stderr}</pre>
          )}
        </div>
      )}
    </div>
  );
}
