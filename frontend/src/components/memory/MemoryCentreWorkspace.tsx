"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Brain, Edit3, Plus, Search, Sparkles, ToggleLeft, ToggleRight, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { MemoryItem } from "@/lib/types";

const CATEGORIES = [
  { id: "user_preferences", label: "User Preferences" },
  { id: "personal_info", label: "Personal Information" },
  { id: "conversation_summaries", label: "Conversation Summaries" },
  { id: "project_memory", label: "Project Memory" },
  { id: "frequent_instructions", label: "Frequent Instructions" },
  { id: "knowledge_memory", label: "Knowledge Memory" },
];

export function MemoryCentreWorkspace() {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [filterCat, setFilterCat] = useState("");
  const [search, setSearch] = useState("");

  const [category, setCategory] = useState("user_preferences");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");

  const [semanticQ, setSemanticQ] = useState("");
  const [semanticHits, setSemanticHits] = useState<
    Array<{ memory_id: string; category: string; content: string; score: number }>
  >([]);

  const loadMemories = useCallback(async () => {
    const params = new URLSearchParams();
    if (filterCat) params.set("category", filterCat);
    if (search.trim()) params.set("q", search.trim());
    const res = await apiFetch<{ memories: MemoryItem[] }>(`/api/memories?${params.toString()}`);
    setMemories(res.memories);
  }, [filterCat, search]);

  useEffect(() => {
    void loadMemories();
  }, [loadMemories]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    await apiFetch("/api/memories", {
      method: "POST",
      body: JSON.stringify({
        category,
        title: title.trim() || content.trim().slice(0, 50),
        content: content.trim(),
      }),
    });
    setTitle("");
    setContent("");
    await loadMemories();
  };

  const handleToggle = async (m: MemoryItem) => {
    await apiFetch(`/api/memories/${m.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_enabled: !m.is_enabled }),
    });
    await loadMemories();
  };

  const handleSaveEdit = async (id: string) => {
    await apiFetch(`/api/memories/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ content: editContent }),
    });
    setEditingId(null);
    await loadMemories();
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/api/memories/${id}`, { method: "DELETE" });
    await loadMemories();
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!semanticQ.trim()) return;
    const res = await apiFetch<{
      matches: Array<{ memory_id: string; category: string; content: string; score: number }>;
    }>(`/api/memories/semantic-search?q=${encodeURIComponent(semanticQ.trim())}`);
    setSemanticHits(res.matches);
  };

  return (
    <div className="h-full overflow-y-auto bg-[#fafafb] dark:bg-[#141519] p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Persistent Memory Centre</h1>
          <p className="text-sm text-[#5a5f6d] dark:text-[#a1a7b5]">
            Explicit user-controlled memory stored in SQLite and semantically indexed in ChromaDB. ZOONIE never saves conversations silently without your control.
          </p>
        </div>

        {/* Add Memory Form */}
        <form
          onSubmit={handleAdd}
          className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-10 rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3 text-xs outline-none"
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Short title (e.g. Preferred Python Style)"
              className="h-10 rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 text-xs outline-none focus:border-[#5b5ce6]"
            />
          </div>
          <textarea
            rows={2}
            required
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write a memory you want ZOONIE to remember across sessions..."
            className="w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] p-3 text-sm outline-none focus:border-[#5b5ce6]"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#111217] dark:bg-white px-4 py-2 text-xs font-medium text-white dark:text-[#111217] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Save to Local Memory
          </button>
        </form>

        {/* Semantic Recall Box */}
        <form
          onSubmit={handleSemanticSearch}
          className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-4 space-y-2.5"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#5b5ce6]">
            <Sparkles className="h-3.5 w-3.5" /> Semantic Memory Recall (ChromaDB)
          </div>
          <div className="flex gap-2">
            <input
              value={semanticQ}
              onChange={(e) => setSemanticQ(e.target.value)}
              placeholder="Test semantic recall (e.g. coding style or dietary preferences)..."
              className="h-9 flex-1 rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3 text-xs outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#5b5ce6] px-4 text-xs font-medium text-white cursor-pointer"
            >
              Recall
            </button>
          </div>
          {semanticHits.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {semanticHits.map((h) => (
                <div
                  key={h.memory_id}
                  className="flex items-center justify-between rounded-xl bg-[#fafafb] dark:bg-[#141519] px-3 py-2 text-xs"
                >
                  <span>{h.content}</span>
                  <span className="ml-2 shrink-0 text-[11px] text-[#5b5ce6]">{h.score}</span>
                </div>
              ))}
            </div>
          )}
        </form>

        {/* Category Tabs & Search */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setFilterCat("")}
              className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                filterCat === ""
                  ? "bg-[#111217] dark:bg-white text-white dark:text-[#111217]"
                  : "border border-[#e5e7eb] dark:border-white/15 text-[#5a5f6d]"
              }`}
            >
              All
            </button>
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setFilterCat(c.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                  filterCat === c.id
                    ? "bg-[#5b5ce6] text-white"
                    : "border border-[#e5e7eb] dark:border-white/15 text-[#5a5f6d]"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-56">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8b91a0]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter memories..."
              className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#1b1d23] pl-8 pr-3 text-xs outline-none"
            />
          </div>
        </div>

        {/* Memory Cards */}
        <div className="space-y-2.5">
          {memories.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#d1d5db] dark:border-white/15 p-10 text-center text-sm text-[#8b91a0]">
              No saved memories in this category yet.
            </div>
          ) : (
            memories.map((m) => (
              <div
                key={m.id}
                className={`rounded-2xl border bg-white dark:bg-[#1b1d23] p-4 transition ${
                  m.is_enabled
                    ? "border-[#e5e7eb] dark:border-white/10"
                    : "border-[#e5e7eb]/50 dark:border-white/5 opacity-60"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <Brain className="h-3.5 w-3.5 text-[#5b5ce6]" />
                      <span className="text-sm font-semibold">{m.title}</span>
                      <span className="rounded-full bg-[#f3f4f6] dark:bg-white/8 px-2 py-0.5 text-[10px] text-[#5a5f6d] dark:text-[#a1a7b5]">
                        {CATEGORIES.find((c) => c.id === m.category)?.label || m.category}
                      </span>
                    </div>
                    {editingId === m.id ? (
                      <div className="mt-2 flex gap-2">
                        <input
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                          className="flex-1 rounded-lg border border-[#5b5ce6] bg-transparent px-2.5 py-1 text-xs outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(m.id)}
                          className="rounded-lg bg-[#5b5ce6] px-3 py-1 text-xs text-white cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <p className="mt-1.5 text-sm text-[#5a5f6d] dark:text-[#a1a7b5]">
                        {m.content}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleToggle(m)}
                      title={m.is_enabled ? "Disable memory" : "Enable memory"}
                      className="rounded-lg p-1.5 text-[#5b5ce6] hover:bg-[#5b5ce6]/10 cursor-pointer"
                    >
                      {m.is_enabled ? (
                        <ToggleRight className="h-5 w-5" />
                      ) : (
                        <ToggleLeft className="h-5 w-5 text-[#8b91a0]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(m.id);
                        setEditContent(m.content);
                      }}
                      className="rounded-lg p-1.5 text-[#8b91a0] hover:bg-[#f3f4f6] dark:hover:bg-white/8 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(m.id)}
                      className="rounded-lg p-1.5 text-[#8b91a0] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
