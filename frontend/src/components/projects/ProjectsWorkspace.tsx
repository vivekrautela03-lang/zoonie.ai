"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Brain,
  FileText,
  FolderPlus,
  MessageSquare,
  Plus,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { LibraryFileItem, ProjectItem } from "@/lib/types";

const TEMPLATES = [
  { name: "Programming", color: "#5b5ce6", instructions: "Write clean, well-typed, testable code with architectural trade-offs." },
  { name: "Studies", color: "#0ea5e9", instructions: "Teach step by step with concrete examples and quick comprehension checks." },
  { name: "Research", color: "#10b981", instructions: "Be rigorous, distinguish evidence from assumptions, and summarize findings clearly." },
  { name: "Business", color: "#f59e0b", instructions: "Be executive, structured, and focused on measurable outcomes and risks." },
  { name: "Creative Writing", color: "#ec4899", instructions: "Use vivid imagery, strong pacing, and preserve my original voice." },
  { name: "Personal", color: "#8b5cf6", instructions: "Be warm, organized, and concise." },
];

interface ProjectDetail {
  project: ProjectItem;
  files: Array<{ id: string; filename: string; file_ext: string; size_bytes: number; chunk_count: number; is_indexed: boolean }>;
  conversations: Array<{ id: string; title: string; model_name: string | null; updated_at: string }>;
  memories: Array<{ id: string; title: string; content: string; category: string; is_enabled: boolean }>;
}

export function ProjectsWorkspace({
  onOpenProjectChat,
  onSelectConversation,
}: {
  onOpenProjectChat: (projectId: string) => void;
  onSelectConversation: (conversationId: string) => void;
}) {
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [libraryFiles, setLibraryFiles] = useState<LibraryFileItem[]>([]);

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newInstructions, setNewInstructions] = useState("");
  const [newColor, setNewColor] = useState("#5b5ce6");

  const [editInstructions, setEditInstructions] = useState("");
  const [saving, setSaving] = useState(false);
  const [newMem, setNewMem] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  const loadProjects = useCallback(async () => {
    const [pRes, lRes] = await Promise.all([
      apiFetch<{ projects: ProjectItem[] }>("/api/projects"),
      apiFetch<{ files: LibraryFileItem[] }>("/api/library"),
    ]);
    setProjects(pRes.projects);
    setLibraryFiles(lRes.files);
    if (!selectedId && pRes.projects.length > 0) {
      setSelectedId(pRes.projects[0].id);
    }
  }, [selectedId]);

  const loadDetail = useCallback(async (id: string) => {
    const res = await apiFetch<ProjectDetail>(`/api/projects/${id}`);
    setDetail(res);
    setEditInstructions(res.project.custom_instructions);
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
    else setDetail(null);
  }, [selectedId, loadDetail]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const res = await apiFetch<{ project: ProjectItem }>("/api/projects", {
      method: "POST",
      body: JSON.stringify({
        name: newName.trim(),
        description: newDesc.trim(),
        custom_instructions: newInstructions.trim(),
        color: newColor,
      }),
    });
    setShowCreate(false);
    setNewName("");
    setNewDesc("");
    setNewInstructions("");
    await loadProjects();
    setSelectedId(res.project.id);
  };

  const handleSaveInstructions = async () => {
    if (!selectedId) return;
    setSaving(true);
    await apiFetch(`/api/projects/${selectedId}`, {
      method: "PATCH",
      body: JSON.stringify({ custom_instructions: editInstructions }),
    });
    setSaving(false);
    setStatusMsg("Project instructions saved.");
    setTimeout(() => setStatusMsg(""), 2200);
    await loadDetail(selectedId);
  };

  const handleDeleteProject = async (id: string) => {
    await apiFetch(`/api/projects/${id}`, { method: "DELETE" });
    if (selectedId === id) setSelectedId(null);
    await loadProjects();
  };

  const handleUploadToProject = async (file: File | undefined) => {
    if (!file || !selectedId) return;
    const fd = new FormData();
    fd.append("file", file);
    fd.append("folder", detail?.project.name || "Project");
    fd.append("project_id", selectedId);
    await apiFetch("/api/library/upload", { method: "POST", body: fd });
    await loadDetail(selectedId);
    await loadProjects();
  };

  const handleAttachExisting = async (fileId: string) => {
    if (!selectedId || !fileId) return;
    await apiFetch(`/api/projects/${selectedId}/files`, {
      method: "POST",
      body: JSON.stringify({ library_file_id: fileId }),
    });
    await loadDetail(selectedId);
    await loadProjects();
  };

  const handleAddProjectMemory = async () => {
    if (!selectedId || !newMem.trim()) return;
    await apiFetch("/api/memories", {
      method: "POST",
      body: JSON.stringify({
        category: "project_memory",
        title: `${detail?.project.name} Note`,
        content: newMem.trim(),
        project_id: selectedId,
      }),
    });
    setNewMem("");
    await loadDetail(selectedId);
  };

  return (
    <div className="h-full overflow-y-auto bg-[#fafafb] dark:bg-[#141519] p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Project Workspaces</h1>
            <p className="text-sm text-[#5a5f6d] dark:text-[#a1a7b5]">
              Isolated workspaces with dedicated instructions, documents, RAG knowledge, and memory.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreate((s) => !s)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#111217] dark:bg-white px-4 py-2.5 text-sm font-medium text-white dark:text-[#111217] hover:opacity-90 cursor-pointer"
          >
            <FolderPlus className="h-4 w-4" />
            <span>New Project</span>
          </button>
        </div>

        {/* Quick Template Chips */}
        {showCreate && (
          <form
            onSubmit={handleCreate}
            className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 space-y-4 animate-zoonie-enter"
          >
            <div className="flex flex-wrap gap-2">
              {TEMPLATES.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => {
                    setNewName(t.name);
                    setNewColor(t.color);
                    setNewInstructions(t.instructions);
                  }}
                  className="rounded-full border border-[#e5e7eb] dark:border-white/15 px-3 py-1 text-xs font-medium hover:border-[#5b5ce6] cursor-pointer"
                >
                  + {t.name}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Project name (e.g. Programming)"
                className="h-10 rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 text-sm outline-none focus:border-[#5b5ce6]"
              />
              <input
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Short description"
                className="h-10 rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3.5 text-sm outline-none focus:border-[#5b5ce6]"
              />
            </div>
            <textarea
              rows={3}
              value={newInstructions}
              onChange={(e) => setNewInstructions(e.target.value)}
              placeholder="Custom instructions applied automatically to every conversation in this project..."
              className="w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] p-3 text-sm outline-none focus:border-[#5b5ce6]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-xl px-4 py-2 text-xs font-medium text-[#5a5f6d] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#5b5ce6] px-4 py-2 text-xs font-medium text-white hover:bg-[#4a4bd4] cursor-pointer"
              >
                Create Project
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6">
          {/* Project List */}
          <div className="space-y-2">
            {projects.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#d1d5db] dark:border-white/15 p-6 text-center text-xs text-[#5a5f6d] dark:text-[#a1a7b5]">
                No projects yet. Click <strong>New Project</strong> to create your first isolated workspace.
              </div>
            ) : (
              projects.map((p) => (
                <div
                  key={p.id}
                  onClick={() => setSelectedId(p.id)}
                  className={`flex items-center justify-between rounded-2xl border p-3.5 transition cursor-pointer ${
                    selectedId === p.id
                      ? "border-[#5b5ce6] bg-[#5b5ce6]/8"
                      : "border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] hover:border-[#5b5ce6]/40"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: p.color }}
                      />
                      <p className="truncate text-sm font-semibold">{p.name}</p>
                    </div>
                    <p className="mt-1 text-[11px] text-[#5a5f6d] dark:text-[#a1a7b5]">
                      {p.conversation_count} chats • {p.file_count} files • {p.memory_count} notes
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteProject(p.id);
                    }}
                    className="rounded-lg p-1.5 text-[#8b91a0] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Active Project Detail */}
          {detail ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5">
                <div>
                  <h2 className="text-xl font-semibold">{detail.project.name}</h2>
                  {detail.project.description && (
                    <p className="text-xs text-[#5a5f6d] dark:text-[#a1a7b5] mt-0.5">
                      {detail.project.description}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenProjectChat(detail.project.id)}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#5b5ce6] px-4 py-2 text-xs font-medium text-white hover:bg-[#4a4bd4] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Project Chat</span>
                </button>
              </div>

              {/* Custom Instructions */}
              <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Custom Project Instructions</h3>
                  {statusMsg && <span className="text-xs text-emerald-500">{statusMsg}</span>}
                </div>
                <textarea
                  rows={3}
                  value={editInstructions}
                  onChange={(e) => setEditInstructions(e.target.value)}
                  placeholder="Instructions scoped strictly to this project..."
                  className="w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] p-3 text-sm outline-none focus:border-[#5b5ce6]"
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveInstructions()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#111217] dark:bg-white px-3.5 py-2 text-xs font-medium text-white dark:text-[#111217] cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Save Instructions</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Project Files (RAG Knowledge Base) */}
                <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold flex items-center gap-1.5">
                      <FileText className="h-4 w-4 text-[#5b5ce6]" /> Knowledge Base Files
                    </h3>
                    <label className="inline-flex items-center gap-1 rounded-lg border border-[#e5e7eb] dark:border-white/15 px-2.5 py-1 text-xs font-medium hover:bg-[#f3f4f6] dark:hover:bg-white/5 cursor-pointer">
                      <Upload className="h-3 w-3" /> Upload
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => void handleUploadToProject(e.target.files?.[0])}
                      />
                    </label>
                  </div>

                  {libraryFiles.length > 0 && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        void handleAttachExisting(e.target.value);
                        e.target.value = "";
                      }}
                      className="w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3 py-1.5 text-xs outline-none"
                    >
                      <option value="">Attach existing file from Library...</option>
                      {libraryFiles.map((lf) => (
                        <option key={lf.id} value={lf.id}>
                          {lf.filename}
                        </option>
                      ))}
                    </select>
                  )}

                  <ul className="space-y-2">
                    {detail.files.length === 0 ? (
                      <li className="text-xs text-[#8b91a0]">No files linked yet.</li>
                    ) : (
                      detail.files.map((f) => (
                        <li
                          key={f.id}
                          className="flex items-center justify-between rounded-xl bg-[#fafafb] dark:bg-[#141519] px-3 py-2 text-xs"
                        >
                          <span className="truncate font-medium">{f.filename}</span>
                          <span className="text-[11px] text-[#8b91a0]">{f.chunk_count} chunks</span>
                        </li>
                      ))
                    )}
                  </ul>
                </div>

                {/* Project Memory */}
                <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 space-y-3">
                  <h3 className="text-sm font-semibold flex items-center gap-1.5">
                    <Brain className="h-4 w-4 text-[#5b5ce6]" /> Isolated Project Memory
                  </h3>
                  <div className="flex gap-2">
                    <input
                      value={newMem}
                      onChange={(e) => setNewMem(e.target.value)}
                      placeholder="Add project fact or decision..."
                      className="flex-1 rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3 py-1.5 text-xs outline-none focus:border-[#5b5ce6]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddProjectMemory()}
                      className="rounded-xl bg-[#5b5ce6] px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                  <ul className="space-y-2">
                    {detail.memories.length === 0 ? (
                      <li className="text-xs text-[#8b91a0]">No project memories saved yet.</li>
                    ) : (
                      detail.memories.map((m) => (
                        <li
                          key={m.id}
                          className="rounded-xl bg-[#fafafb] dark:bg-[#141519] px-3 py-2 text-xs"
                        >
                          {m.content}
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              </div>

              {/* Project Conversations */}
              <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 space-y-3">
                <h3 className="text-sm font-semibold flex items-center gap-1.5">
                  <MessageSquare className="h-4 w-4 text-[#5b5ce6]" /> Project Conversations
                </h3>
                {detail.conversations.length === 0 ? (
                  <p className="text-xs text-[#8b91a0]">
                    No conversations inside this project yet. Click &quot;New Project Chat&quot; above.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {detail.conversations.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onSelectConversation(c.id)}
                        className="rounded-xl border border-[#e5e7eb] dark:border-white/10 bg-[#fafafb] dark:bg-[#141519] p-3 text-left text-xs hover:border-[#5b5ce6] cursor-pointer"
                      >
                        <p className="font-semibold truncate">{c.title}</p>
                        <p className="text-[11px] text-[#8b91a0] mt-0.5">{c.model_name || "Local model"}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center rounded-2xl border border-dashed border-[#d1d5db] dark:border-white/15 p-12 text-sm text-[#8b91a0]">
              Select or create a project to manage its isolated knowledge and chats.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
