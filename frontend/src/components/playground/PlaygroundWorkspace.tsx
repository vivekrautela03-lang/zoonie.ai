"use client";

import React, { useState } from "react";
import { Columns2, Loader2, Play, Zap } from "lucide-react";
import { MarkdownRenderer } from "@/components/chat/MarkdownRenderer";
import { streamSSE } from "@/lib/api";
import type { InstalledModel } from "@/lib/types";

interface RunOutput {
  text: string;
  loading: boolean;
  tokens: number;
  latencyMs: number;
  tokPerSec: number | null;
  error: string;
}

const EMPTY_OUT: RunOutput = {
  text: "",
  loading: false,
  tokens: 0,
  latencyMs: 0,
  tokPerSec: null,
  error: "",
};

export function PlaygroundWorkspace({
  installedModels,
}: {
  installedModels: InstalledModel[];
}) {
  const chatModels = installedModels.filter((m) => !m.is_embedding_model);
  const [modelA, setModelA] = useState(chatModels[0]?.name || "");
  const [modelB, setModelB] = useState(chatModels[1]?.name || chatModels[0]?.name || "");
  const [compareMode, setCompareMode] = useState(true);

  const [systemPrompt, setSystemPrompt] = useState(
    "You are a concise, precise technical assistant."
  );
  const [prompt, setPrompt] = useState("");
  const [temperature, setTemperature] = useState(0.7);
  const [topP, setTopP] = useState(0.9);
  const [maxTokens, setMaxTokens] = useState(1024);
  const [contextLength, setContextLength] = useState(4096);

  const [outA, setOutA] = useState<RunOutput>(EMPTY_OUT);
  const [outB, setOutB] = useState<RunOutput>(EMPTY_OUT);

  const runSide = async (
    model: string,
    setter: React.Dispatch<React.SetStateAction<RunOutput>>
  ) => {
    if (!model) return;
    setter({ ...EMPTY_OUT, loading: true });
    try {
      await streamSSE(
        "/api/models/playground/run",
        {
          prompt,
          system_prompt: systemPrompt,
          model,
          temperature,
          top_p: topP,
          max_tokens: maxTokens,
          context_length: contextLength,
        },
        (evt) => {
          if (evt.error) {
            setter((p) => ({ ...p, loading: false, error: String(evt.error) }));
            return;
          }
          setter((p) => ({
            ...p,
            text: p.text + (typeof evt.delta === "string" ? evt.delta : ""),
            tokens: typeof evt.tokens === "number" ? evt.tokens : p.tokens,
            latencyMs: typeof evt.latency_ms === "number" ? evt.latency_ms : p.latencyMs,
            tokPerSec:
              typeof evt.tokens_per_second === "number"
                ? evt.tokens_per_second
                : p.tokPerSec,
            loading: !evt.done,
          }));
        }
      );
      setter((p) => ({ ...p, loading: false }));
    } catch (err) {
      setter((p) => ({
        ...p,
        loading: false,
        error: err instanceof Error ? err.message : "Execution failed.",
      }));
    }
  };

  const handleRun = async () => {
    if (!prompt.trim() || !modelA) return;
    if (compareMode && modelB) {
      await Promise.all([runSide(modelA, setOutA), runSide(modelB, setOutB)]);
    } else {
      await runSide(modelA, setOutA);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#fafafb] dark:bg-[#141519] p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">AI Playground</h1>
            <p className="text-sm text-[#5a5f6d] dark:text-[#a1a7b5]">
              Tune generation parameters and benchmark two local models side by side.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCompareMode((c) => !c)}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium cursor-pointer ${
              compareMode
                ? "border-[#5b5ce6] bg-[#5b5ce6]/10 text-[#5b5ce6]"
                : "border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#1b1d23]"
            }`}
          >
            <Columns2 className="h-4 w-4" />
            <span>{compareMode ? "Side-by-Side Comparison ON" : "Single Model Mode"}</span>
          </button>
        </div>

        {/* Parameter Controls */}
        <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div>
              <label className="flex justify-between font-medium mb-1">
                <span>Temperature</span>
                <span className="font-mono">{temperature}</span>
              </label>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="w-full accent-[#5b5ce6]"
              />
            </div>
            <div>
              <label className="flex justify-between font-medium mb-1">
                <span>Top P</span>
                <span className="font-mono">{topP}</span>
              </label>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={topP}
                onChange={(e) => setTopP(Number(e.target.value))}
                className="w-full accent-[#5b5ce6]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Max Tokens</label>
              <input
                type="number"
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value))}
                className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3 outline-none"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Context Window</label>
              <input
                type="number"
                value={contextLength}
                onChange={(e) => setContextLength(Number(e.target.value))}
                className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3 outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <textarea
              rows={2}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="System prompt..."
              className="rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] p-3 text-xs outline-none focus:border-[#5b5ce6]"
            />
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Enter test prompt to benchmark..."
              className="rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] p-3 text-xs outline-none focus:border-[#5b5ce6]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-medium text-[#5a5f6d]">Model A:</span>
                <select
                  value={modelA}
                  onChange={(e) => setModelA(e.target.value)}
                  className="h-9 rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3 outline-none"
                >
                  {chatModels.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              {compareMode && (
                <div className="flex items-center gap-2">
                  <span className="font-medium text-[#5a5f6d]">Model B:</span>
                  <select
                    value={modelB}
                    onChange={(e) => setModelB(e.target.value)}
                    className="h-9 rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3 outline-none"
                  >
                    {chatModels.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={!prompt.trim() || !modelA || outA.loading || outB.loading}
              onClick={() => void handleRun()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#5b5ce6] px-5 py-2 text-xs font-medium text-white hover:bg-[#4a4bd4] disabled:opacity-45 cursor-pointer"
            >
              {outA.loading || outB.loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" />
              )}
              <span>Run Experiment</span>
            </button>
          </div>
        </div>

        {/* Comparison Output Columns */}
        <div className={`grid gap-5 ${compareMode ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1"}`}>
          {[
            { label: `Model A — ${modelA || "None"}`, data: outA },
            ...(compareMode ? [{ label: `Model B — ${modelB || "None"}`, data: outB }] : []),
          ].map((col) => (
            <div
              key={col.label}
              className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 min-h-[260px] flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between border-b border-[#e5e7eb] dark:border-white/10 pb-3 mb-3">
                  <span className="font-mono text-xs font-semibold">{col.label}</span>
                  <div className="flex items-center gap-2 text-[11px] text-[#5a5f6d] dark:text-[#a1a7b5]">
                    {col.data.tokPerSec && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#5b5ce6]/10 px-2 py-0.5 text-[#5b5ce6] font-semibold">
                        <Zap className="h-3 w-3" /> {col.data.tokPerSec} tok/s
                      </span>
                    )}
                    {col.data.latencyMs > 0 && (
                      <span>{(col.data.latencyMs / 1000).toFixed(2)}s</span>
                    )}
                  </div>
                </div>
                {col.data.error ? (
                  <p className="text-xs text-red-500">{col.data.error}</p>
                ) : col.data.text ? (
                  <MarkdownRenderer content={col.data.text} />
                ) : col.data.loading ? (
                  <div className="flex items-center gap-2 text-xs text-[#8b91a0]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#5b5ce6]" /> Streaming tokens...
                  </div>
                ) : (
                  <p className="text-xs text-[#8b91a0]">Output will stream here.</p>
                )}
              </div>
              {col.data.tokens > 0 && (
                <p className="mt-4 border-t border-[#e5e7eb]/60 dark:border-white/8 pt-2 text-[11px] text-[#8b91a0]">
                  Tokens generated: {col.data.tokens}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
