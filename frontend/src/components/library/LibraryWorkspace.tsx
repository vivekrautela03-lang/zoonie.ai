"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Edit2,
  FileText,
  Loader2,
  MessageSquarePlus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { LibraryFileItem, RagSource } from "@/lib/types";

export function LibraryWorkspace({
  onAskInChat,
}: {
  onAskInChat: (file: LibraryFileItem) => void;
}) {
  const [files, setFiles] = useState<LibraryFileItem[]>([]);
  const [search, setSearch] = useState("");
  const [folder, setFolder] = useState("General");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const [previewFile, setPreviewFile] = useState<LibraryFileItem | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // Live RAG test search
  const [ragQuery, setRagQuery] = useState("");
  const [ragResults, setRagResults] = useState<RagSource[]>([]);
  const [ragLoading, setRagLoading] = useState(false);

  const loadFiles = useCallback(async () => {
    const qs = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : "";
    const res = await apiFetch<{ files: LibraryFileItem[] }>(`/api/library${qs}`);
    setFiles(res.files);
  }, [search]);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  const handleUpload = async (fileList: FileList | null) => {
    if (!fileList?.length) return;
    setUploading(true);
    setError("");
    try {
      for (const file of Array.from(fileList)) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("folder", folder || "General");
        await apiFetch("/api/library/upload", { method: "POST", body: fd });
      }
      await loadFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const handleOpenPreview = async (id: string) => {
    const res = await apiFetch<{ file: LibraryFileItem }>(`/api/library/${id}`);
    setPreviewFile(res.file);
  };

  const handleRename = async (id: string) => {
    if (!renameValue.trim()) return;
    await apiFetch(`/api/library/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ filename: renameValue.trim() }),
    });
    setRenamingId(null);
    await loadFiles();
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/api/library/${id}`, { method: "DELETE" });
    if (previewFile?.id === id) setPreviewFile(null);
    await loadFiles();
  };

  const handleRagSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ragQuery.trim()) return;
    setRagLoading(true);
    try {
      const res = await apiFetch<{ matches: RagSource[] }>("/api/library/search-rag", {
        method: "POST",
        body: JSON.stringify({ query: ragQuery.trim(), top_k: 5 }),
      });
      setRagResults(res.matches);
    } finally {
      setRagLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#fafafb] dark:bg-[#141519] p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Local Document Library &amp; RAG</h1>
            <p className="text-sm text-[#5a5f6d] dark:text-[#a1a7b5]">
              Upload PDF, DOCX, TXT, CSV, XLSX, Markdown, or Images. Text is extracted and indexed locally into ChromaDB.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              placeholder="Folder"
              className="h-10 w-32 rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#1b1d23] px-3 text-xs outline-none"
            />
            <label className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#111217] dark:bg-white px-4 text-sm font-medium text-white dark:text-[#111217] hover:opacity-90 cursor-pointer">
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              <span>Upload Files</span>
              <input
                type="file"
                multiple
                accept=".pdf,.docx,.txt,.csv,.xlsx,.md,.markdown,.png,.jpg,.jpeg,.webp,.gif,.json,.py,.ts,.js"
                className="hidden"
                onChange={(e) => {
                  void handleUpload(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/8 px-4 py-3 text-xs text-red-600 dark:text-red-400">
            {error}
          </div>
        )}

        {/* Semantic RAG Search Tester */}
        <form
          onSubmit={handleRagSearch}
          className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#5b5ce6]">
            <Sparkles className="h-4 w-4" />
            <span>Semantic Document Retrieval (Local ChromaDB RAG)</span>
          </div>
          <div className="flex gap-2">
            <input
              value={ragQuery}
              onChange={(e) => setRagQuery(e.target.value)}
              placeholder="Query across your indexed local documents..."
              className="h-10 flex-1 rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 text-sm outline-none focus:border-[#5b5ce6]"
            />
            <button
              type="submit"
              disabled={ragLoading}
              className="rounded-xl bg-[#5b5ce6] px-4 text-xs font-medium text-white hover:bg-[#4a4bd4] cursor-pointer"
            >
              {ragLoading ? "Searching..." : "Retrieve"}
            </button>
          </div>
          {ragResults.length > 0 && (
            <div className="space-y-2 pt-2">
              {ragResults.map((hit, idx) => (
                <div
                  key={`${hit.file_id}-${idx}`}
                  className="rounded-xl border border-[#e5e7eb] dark:border-white/10 bg-[#fafafb] dark:bg-[#141519] p-3 text-xs"
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span className="text-[#5b5ce6]">{hit.filename} (chunk {hit.chunk_index})</span>
                    <span className="text-[#8b91a0]">Score: {hit.score}</span>
                  </div>
                  <p className="mt-1 text-[#5a5f6d] dark:text-[#a1a7b5] whitespace-pre-wrap">
                    {hit.content}
                  </p>
                </div>
              ))}
            </div>
          )}
        </form>

        {/* Filter Bar */}
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8b91a0]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter documents by filename, folder, or extracted text..."
            className="h-10 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#1b1d23] pl-10 pr-4 text-sm outline-none focus:border-[#5b5ce6]"
          />
        </div>

        {/* File Grid + Preview Drawer */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6">
          <div className="space-y-2.5">
            {files.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#d1d5db] dark:border-white/15 p-12 text-center text-sm text-[#8b91a0]">
                No local documents uploaded yet. Upload a PDF, DOCX, TXT, CSV, XLSX, or Markdown file to start using Document RAG.
              </div>
            ) : (
              files.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-4 hover:border-[#5b5ce6]/40 transition"
                >
                  <div
                    onClick={() => void handleOpenPreview(f.id)}
                    className="min-w-0 flex-1 cursor-pointer"
                  >
                    {renamingId === f.id ? (
                      <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                        <input
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          className="h-8 rounded-lg border border-[#5b5ce6] bg-transparent px-2 text-xs outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRename(f.id)}
                          className="rounded-lg bg-[#5b5ce6] px-2.5 py-1 text-xs text-white cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <p className="truncate text-sm font-semibold flex items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-[#5b5ce6]" />
                        <span>{f.filename}</span>
                      </p>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#5a5f6d] dark:text-[#a1a7b5]">
                      <span className="rounded bg-[#f3f4f6] dark:bg-white/8 px-1.5 py-0.5">
                        {f.folder}
                      </span>
                      <span>{(f.size_bytes / 1024).toFixed(1)} KB</span>
                      <span>•</span>
                      <span className={f.is_indexed ? "text-emerald-600 dark:text-emerald-400" : ""}>
                        {f.is_indexed
                          ? `RAG Indexed (${f.chunk_count} chunks via ${f.embedding_model})`
                          : "Not indexed"}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onAskInChat(f)}
                      title="Ask ZOONIE about this document"
                      className="inline-flex items-center gap-1 rounded-lg bg-[#5b5ce6]/10 px-2.5 py-1.5 text-xs font-medium text-[#5b5ce6] hover:bg-[#5b5ce6]/20 cursor-pointer"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Ask AI</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(f.id);
                        setRenameValue(f.filename);
                      }}
                      title="Rename"
                      className="rounded-lg p-1.5 text-[#8b91a0] hover:bg-[#f3f4f6] dark:hover:bg-white/8 cursor-pointer"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(f.id)}
                      title="Delete"
                      className="rounded-lg p-1.5 text-[#8b91a0] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Document Preview Pane */}
          <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 h-fit sticky top-4">
            <div className="flex items-center justify-between border-b border-[#e5e7eb] dark:border-white/10 pb-3">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <BookOpen className="h-4 w-4 text-[#5b5ce6]" /> Document Preview
              </h3>
              {previewFile && (
                <button
                  type="button"
                  onClick={() => setPreviewFile(null)}
                  className="text-[#8b91a0] hover:text-[#111217] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {previewFile ? (
              <div className="mt-3 space-y-3">
                <p className="text-sm font-semibold break-all">{previewFile.filename}</p>
                <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-xl bg-[#fafafb] dark:bg-[#141519] p-3 text-xs leading-relaxed text-[#5a5f6d] dark:text-[#a1a7b5]">
                  {previewFile.extracted_text || "No text content extracted."}
                </pre>
              </div>
            ) : (
              <p className="mt-4 text-xs text-[#8b91a0]">
                Click any document to inspect its locally extracted text and RAG indexing details.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
