"use client";

import React, { useEffect, useState } from "react";
import {
  BarChart3,
  BookOpen,
  Calculator,
  Code2,
  FileSearch,
  FileText,
  GraduationCap,
  Languages,
  Loader2,
  PenTool,
  Play,
  Sparkles,
} from "lucide-react";
import { MarkdownRenderer } from "@/components/chat/MarkdownRenderer";
import { apiFetch, streamSSE } from "@/lib/api";
import type { LibraryFileItem } from "@/lib/types";

const TOOLS = [
  { id: "writing", name: "Writing Assistant", desc: "Polish drafts, emails, and articles", icon: PenTool, mode: "llm" },
  { id: "coding", name: "Coding Assistant", desc: "Generate, refactor, and debug code", icon: Code2, mode: "llm" },
  { id: "summarizer", name: "Document Summariser", desc: "Executive summaries & takeaways", icon: FileText, mode: "llm" },
  { id: "translator", name: "Translator", desc: "Accurate offline translation", icon: Languages, mode: "llm" },
  { id: "data_analyst", name: "Data Analyst", desc: "Analyze tables, CSVs & metrics", icon: BarChart3, mode: "llm" },
  { id: "research", name: "Research Assistant", desc: "Structured deep breakdowns", icon: Sparkles, mode: "llm" },
  { id: "calculator", name: "Calculator", desc: "Safe scientific math engine", icon: Calculator, mode: "calc" },
  { id: "text_extractor", name: "Text Extractor", desc: "Extract raw text & stats from files", icon: BookOpen, mode: "extract" },
  { id: "file_analyser", name: "File Analyser", desc: "AI insights from uploaded files", icon: FileSearch, mode: "llm" },
  { id: "study", name: "Study Assistant", desc: "Intuition + self-test flashcards", icon: GraduationCap, mode: "llm" },
] as const;

export function AIToolsWorkspace({ activeModel }: { activeModel: string }) {
  const [selectedId, setSelectedId] = useState<string>("writing");
  const [inputText, setInputText] = useState("");
  const [extraInstruction, setExtraInstruction] = useState("");
  const [selectedFileId, setSelectedFileId] = useState("");
  const [files, setFiles] = useState<LibraryFileItem[]>([]);

  const [output, setOutput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    apiFetch<{ files: LibraryFileItem[] }>("/api/library")
      .then((res) => setFiles(res.files))
      .catch(() => {});
  }, []);

  const currentTool = TOOLS.find((t) => t.id === selectedId) || TOOLS[0];

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setOutput("");
    setLoading(true);
    try {
      if (currentTool.mode === "calc") {
        const res = await apiFetch<{ expression: string; result: string }>("/api/tools/calculate", {
          method: "POST",
          body: JSON.stringify({ expression: inputText }),
        });
        setOutput(`### Result\n\n\`${res.expression}\` = **${res.result}**`);
      } else if (currentTool.mode === "extract") {
        if (!selectedFileId) {
          throw new Error("Select a document from your Library to extract text.");
        }
        const res = await apiFetch<{
          filename: string;
          word_count: number;
          line_count: number;
          char_count: number;
          extracted_text: string;
        }>(`/api/tools/extract/${selectedFileId}`);
        setOutput(
          `### ${res.filename}\n\n- **Words:** ${res.word_count}\n- **Lines:** ${res.line_count}\n- **Characters:** ${res.char_count}\n\n---\n\n\`\`\`text\n${res.extracted_text}\n\`\`\``
        );
      } else {
        await streamSSE(
          "/api/tools/run",
          {
            tool_id: currentTool.id,
            input_text: inputText,
            extra_instruction: extraInstruction,
            file_id: selectedFileId || undefined,
            model: activeModel || undefined,
          },
          (evt) => {
            if (evt.error) {
              setError(String(evt.error));
              return;
            }
            if (typeof evt.delta === "string") {
              setOutput((prev) => prev + evt.delta);
            }
          }
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tool execution failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#fafafb] dark:bg-[#141519] p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tasks &amp; AI Tools Centre</h1>
          <p className="text-sm text-[#5a5f6d] dark:text-[#a1a7b5]">
            10 functional offline workflows powered by your local LLM, math engine, and document extractor.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-6">
          {/* Tool Selector List */}
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-2 h-fit">
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSelectedId(t.id);
                  setOutput("");
                  setError("");
                }}
                className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition cursor-pointer ${
                  selectedId === t.id
                    ? "border-[#5b5ce6] bg-[#5b5ce6]/8"
                    : "border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] hover:border-[#5b5ce6]/40"
                }`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#5b5ce6]/10 text-[#5b5ce6]">
                  <t.icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold truncate">{t.name}</p>
                  <p className="text-[11px] text-[#5a5f6d] dark:text-[#a1a7b5] truncate">
                    {t.desc}
                  </p>
                </div>
              </button>
            ))}
          </div>

          {/* Active Tool Runner */}
          <div className="space-y-4">
            <form
              onSubmit={handleRun}
              className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 space-y-4"
            >
              <div>
                <h2 className="text-lg font-semibold">{currentTool.name}</h2>
                <p className="text-xs text-[#5a5f6d] dark:text-[#a1a7b5]">{currentTool.desc}</p>
              </div>

              {(currentTool.mode === "extract" || currentTool.mode === "llm") && (
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {currentTool.mode === "extract"
                      ? "Select Document from Library *"
                      : "Attach Document from Library (optional)"}
                  </label>
                  <select
                    value={selectedFileId}
                    onChange={(e) => setSelectedFileId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3 text-xs outline-none"
                  >
                    <option value="">None</option>
                    {files.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.filename} ({f.folder})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {currentTool.mode === "llm" && (
                <input
                  value={extraInstruction}
                  onChange={(e) => setExtraInstruction(e.target.value)}
                  placeholder={
                    currentTool.id === "translator"
                      ? "Target language & tone (e.g. Translate into Spanish, formal)"
                      : "Optional task instruction (tone, format, target audience)..."
                  }
                  className="h-10 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 text-xs outline-none focus:border-[#5b5ce6]"
                />
              )}

              {currentTool.mode !== "extract" && (
                <textarea
                  rows={currentTool.mode === "calc" ? 2 : 5}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={
                    currentTool.mode === "calc"
                      ? "Enter math expression, e.g. sqrt(144) + (25 * 4) / 2 + sin(pi / 2)"
                      : "Paste text, code, CSV data, or question here..."
                  }
                  className="w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] p-3 text-sm outline-none focus:border-[#5b5ce6]"
                />
              )}

              {error && <p className="text-xs text-red-500">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-xl bg-[#5b5ce6] px-5 py-2.5 text-xs font-medium text-white hover:bg-[#4a4bd4] disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" />
                )}
                <span>Run {currentTool.name}</span>
              </button>
            </form>

            {/* Result Panel */}
            <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 min-h-[200px]">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#8b91a0] mb-3">
                Output
              </h3>
              {output ? (
                <MarkdownRenderer content={output} />
              ) : (
                <p className="text-xs text-[#8b91a0]">
                  Run the selected tool above to see live local output.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
