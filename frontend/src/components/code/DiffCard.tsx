"use client";

import React, { useState } from "react";
import { Check, ChevronDown, FileCode2, RotateCcw } from "lucide-react";

export interface ProposedFile {
  path: string;
  content: string;
  is_new?: boolean;
  previous_content?: string;
  diff?: string;
}

interface DiffCardProps {
  files: ProposedFile[];
  applied: boolean;
  undone?: boolean;
  onInspectFile: (file: ProposedFile) => void;
  onApprove: () => Promise<void>;
  onUndo?: () => Promise<void>;
}

export function DiffCard({
  files,
  applied,
  undone,
  onInspectFile,
  onApprove,
  onUndo,
}: DiffCardProps) {
  const [expandedDiff, setExpandedDiff] = useState<string | null>(
    files.length === 1 && !applied ? files[0].path : null
  );

  return (
    <div className="rounded-2xl border border-[#5b5ce6]/30 bg-[#5b5ce6]/6 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-[#5b5ce6] flex items-center gap-1.5 text-xs">
          <FileCode2 className="h-3.5 w-3.5" />
          {undone
            ? "Changes Restored (Undone)"
            : applied
              ? `Written to PC (${files.length} file${files.length === 1 ? "" : "s"})`
              : `Review File Changes (${files.length})`}
        </span>
        {applied && !undone && (
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
              <Check className="h-3 w-3" /> Saved
            </span>
            {onUndo && (
              <button
                type="button"
                onClick={() => void onUndo()}
                title="Undo & restore previous file contents on PC"
                className="inline-flex items-center gap-1 rounded-md border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#171921] px-2 py-0.5 text-[10px] font-medium hover:border-amber-500 hover:text-amber-600 cursor-pointer"
              >
                <RotateCcw className="h-2.5 w-2.5" /> Undo
              </button>
            )}
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        {files.map((pf) => {
          const isOpen = expandedDiff === pf.path;
          const lines = pf.content.split("\n").length;
          return (
            <div
              key={pf.path}
              className="overflow-hidden rounded-xl border border-[#e5e7eb]/70 dark:border-white/10 bg-white dark:bg-[#0d0e13]"
            >
              <div className="flex items-center justify-between px-2.5 py-1.5">
                <button
                  type="button"
                  onClick={() => onInspectFile(pf)}
                  className="flex items-center gap-1.5 min-w-0 text-left font-mono text-[11px] font-medium hover:text-[#5b5ce6] cursor-pointer"
                >
                  <span
                    className={`rounded px-1 py-0.2 text-[9px] font-bold uppercase ${
                      pf.is_new
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {pf.is_new ? "NEW" : "EDIT"}
                  </span>
                  <span className="truncate">{pf.path}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setExpandedDiff(isOpen ? null : pf.path)}
                  className="inline-flex items-center gap-1 text-[10px] text-[#8b91a0] hover:text-[#111217] dark:hover:text-white cursor-pointer shrink-0 ml-2"
                >
                  <span>{isOpen ? "Hide Diff" : `Diff (${lines}L)`}</span>
                  <ChevronDown
                    className={`h-3 w-3 transition-transform ${isOpen ? "rotate-180" : ""}`}
                  />
                </button>
              </div>

              {isOpen && (
                <div className="max-h-48 overflow-auto border-t border-white/10 bg-[#0b0d12] p-2 font-mono text-[10.5px] leading-relaxed">
                  {(pf.diff || pf.content)
                    .split("\n")
                    .slice(0, 120)
                    .map((line, idx) => {
                      const cls = line.startsWith("+") && !line.startsWith("+++")
                        ? "bg-emerald-500/15 text-emerald-300"
                        : line.startsWith("-") && !line.startsWith("---")
                          ? "bg-red-500/15 text-red-300"
                          : line.startsWith("@@")
                            ? "text-indigo-400"
                            : "text-gray-300";
                      return (
                        <div key={idx} className={`whitespace-pre px-1 ${cls}`}>
                          {line || " "}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!applied && (
        <button
          type="button"
          onClick={() => void onApprove()}
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-xl bg-[#5b5ce6] text-xs font-semibold text-white hover:bg-[#4a4bd4] cursor-pointer"
        >
          <Check className="h-3.5 w-3.5" /> Approve &amp; Write to PC
        </button>
      )}
    </div>
  );
}
