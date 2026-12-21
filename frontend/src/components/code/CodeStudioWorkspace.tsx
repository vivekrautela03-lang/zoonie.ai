"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Code2,
  Eye,
  FolderOpen,
  FolderSearch,
  Globe,
  HardDrive,
  Loader2,
  Play,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  X,
} from "lucide-react";
import { apiFetch, streamSSE } from "@/lib/api";
import { MarkdownRenderer } from "@/components/chat/MarkdownRenderer";
import { FileTree, type SearchHit, type WsFile } from "./FileTree";
import { DiffCard, type ProposedFile } from "./DiffCard";
import type { InstalledModel } from "@/lib/types";

interface CommandProposal {
  id: string;
  command: string;
  status: "pending" | "running" | "done" | "rejected";
  runId?: string;
  exitCode?: number;
  output?: string;
}

interface AgentTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  steps?: string[];
  files?: ProposedFile[];
  filesApplied?: boolean;
  filesUndone?: boolean;
  commands?: CommandProposal[];
  model?: string;
}

interface OpenTab {
  path: string;
  content: string;
  savedContent: string;
}

interface TerminalEntry {
  id: string;
  runId?: string;
  command: string;
  cwd: string;
  running: boolean;
  exit_code?: number;
  output: string;
}

export function CodeStudioWorkspace({
  installedModels,
  activeModel,
}: {
  installedModels: InstalledModel[];
  activeModel: string;
}) {
  const chatModels = installedModels.filter((m) => !m.is_embedding_model);
  const preferredCoder =
    chatModels.find((m) => m.name.toLowerCase().includes("coder"))?.name ||
    activeModel ||
    chatModels[0]?.name ||
    "";

  // Active PC folder / sandbox workspace
  const [workspaces, setWorkspaces] = useState<string[]>([]);
  const [workspace, setWorkspace] = useState<string>("");
  const [localPath, setLocalPath] = useState<string>("");
  const [pcPathInput, setPcPathInput] = useState<string>("");
  const [activeFolderDisplay, setActiveFolderDisplay] = useState<string>("");
  const [suggestedPaths, setSuggestedPaths] = useState<string[]>([]);
  const [folderError, setFolderError] = useState("");
  const [browsing, setBrowsing] = useState(false);

  // Explorer + Multi-Tab Editor
  const [explorerOpen, setExplorerOpen] = useState(true);
  const [files, setFiles] = useState<WsFile[]>([]);
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [activeTabPath, setActiveTabPath] = useState("");
  const [saving, setSaving] = useState(false);

  // Preview (HTML srcDoc OR Live Localhost URL)
  const [centerMode, setCenterMode] = useState<"editor" | "html" | "url">("editor");
  const [previewUrl, setPreviewUrl] = useState("http://localhost:3000");
  const [previewReloadKey, setPreviewReloadKey] = useState(0);

  // Real-Time Streaming Integrated PC Terminal
  const [terminalOpen, setTerminalOpen] = useState(true);
  const [termInput, setTermInput] = useState("");
  const [termLogs, setTermLogs] = useState<TerminalEntry[]>([]);
  const termBottomRef = useRef<HTMLDivElement | null>(null);

  // ZOONIE Agent State
  const [agentModel, setAgentModel] = useState(preferredCoder);
  const [prompt, setPrompt] = useState("");
  const [autoWriteFiles, setAutoWriteFiles] = useState(false);
  const [alwaysAllowCmds, setAlwaysAllowCmds] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [turns, setTurns] = useState<AgentTurn[]>([]);
  const [toast, setToast] = useState("");

  const agentEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1120) {
      setExplorerOpen(false);
    }
  }, []);

  useEffect(() => {
    if (!agentModel && preferredCoder) setAgentModel(preferredCoder);
  }, [agentModel, preferredCoder]);

  useEffect(() => {
    agentEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns, streamingText]);

  useEffect(() => {
    termBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [termLogs]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 2800);
  };

  const activeTab = openTabs.find((t) => t.path === activeTabPath) || null;
  const isDirty = Boolean(activeTab && activeTab.content !== activeTab.savedContent);

  const folderQuery = useCallback(
    (wsOverride?: string, lpOverride?: string) => {
      const lp = lpOverride !== undefined ? lpOverride : localPath;
      const ws = wsOverride !== undefined ? wsOverride : workspace;
      const params = new URLSearchParams();
      if (lp) params.set("local_path", lp);
      else if (ws) params.set("workspace", ws);
      return params.toString();
    },
    [localPath, workspace]
  );

  const openFileInTab = useCallback(
    async (relPath: string, forceReload = false) => {
      if (!relPath) return;
      const existing = openTabs.find((t) => t.path === relPath);
      if (existing && !forceReload) {
        setActiveTabPath(relPath);
        setCenterMode("editor");
        return;
      }
      const qs = folderQuery();
      const res = await apiFetch<{ content: string }>(
        `/api/code-studio/file?${qs}&path=${encodeURIComponent(relPath)}`
      );
      setOpenTabs((prev) => {
        const filtered = prev.filter((t) => t.path !== relPath);
        return [...filtered, { path: relPath, content: res.content, savedContent: res.content }];
      });
      setActiveTabPath(relPath);
      setCenterMode("editor");
    },
    [folderQuery, openTabs]
  );

  const loadFiles = useCallback(
    async (wsOverride?: string, lpOverride?: string, autoOpenFirst = false) => {
      const qs = folderQuery(wsOverride, lpOverride);
      if (!qs) return;
      const res = await apiFetch<{ path: string; name: string; files: WsFile[] }>(
        `/api/code-studio/files?${qs}`
      );
      setActiveFolderDisplay(res.path);
      setPcPathInput(res.path);
      setFiles(res.files);
      if (autoOpenFirst && res.files.length > 0) {
        const first = res.files[0].path;
        const fRes = await apiFetch<{ content: string }>(
          `/api/code-studio/file?${qs}&path=${encodeURIComponent(first)}`
        );
        setOpenTabs([{ path: first, content: fRes.content, savedContent: fRes.content }]);
        setActiveTabPath(first);
      }
    },
    [folderQuery]
  );

  const loadWorkspaces = useCallback(async () => {
    const res = await apiFetch<{
      workspaces: string[];
      default: string;
      default_path: string;
      suggested_pc_paths: string[];
    }>("/api/code-studio/workspaces");
    setWorkspaces(res.workspaces);
    setSuggestedPaths(res.suggested_pc_paths || []);
    setWorkspace((prev) => prev || res.default);
    if (!localPath) {
      setActiveFolderDisplay(res.default_path);
      setPcPathInput(res.default_path);
    }
  }, [localPath]);

  useEffect(() => {
    void loadWorkspaces();
  }, [loadWorkspaces]);

  useEffect(() => {
    if (localPath || workspace) {
      void loadFiles(undefined, undefined, openTabs.length === 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localPath, workspace]);

  const handleOpenPcFolder = async (targetPath: string) => {
    const cleaned = targetPath.trim();
    if (!cleaned) return;
    setFolderError("");
    try {
      const res = await apiFetch<{ local_path: string; files: WsFile[] }>(
        "/api/code-studio/pc-folder",
        {
          method: "POST",
          body: JSON.stringify({ local_path: cleaned, create_if_missing: true }),
        }
      );
      setLocalPath(res.local_path);
      setActiveFolderDisplay(res.local_path);
      setPcPathInput(res.local_path);
      setFiles(res.files);
      setOpenTabs([]);
      setActiveTabPath("");
      if (res.files[0]) {
        const qs = `local_path=${encodeURIComponent(res.local_path)}`;
        const fRes = await apiFetch<{ content: string }>(
          `/api/code-studio/file?${qs}&path=${encodeURIComponent(res.files[0].path)}`
        );
        setOpenTabs([{ path: res.files[0].path, content: fRes.content, savedContent: fRes.content }]);
        setActiveTabPath(res.files[0].path);
      }
      showToast(`Opened: ${res.local_path}`);
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : "Could not open folder on PC.");
    }
  };

  const handleBrowseNativeFolder = async () => {
    setBrowsing(true);
    setFolderError("");
    try {
      const res = await apiFetch<{ cancelled?: boolean; local_path?: string; files?: WsFile[] }>(
        "/api/code-studio/browse-folder",
        { method: "POST" }
      );
      if (!res.cancelled && res.local_path) {
        await handleOpenPcFolder(res.local_path);
      }
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : "Folder picker failed.");
    } finally {
      setBrowsing(false);
    }
  };

  const handleSaveTab = async () => {
    if (!activeTab) return;
    setSaving(true);
    try {
      const qs = !localPath && workspace ? `?workspace=${encodeURIComponent(workspace)}` : "";
      await apiFetch(`/api/code-studio/file${qs}`, {
        method: "PUT",
        body: JSON.stringify({
          path: activeTab.path,
          content: activeTab.content,
          local_path: localPath || undefined,
        }),
      });
      setOpenTabs((prev) =>
        prev.map((t) =>
          t.path === activeTab.path ? { ...t, savedContent: t.content } : t
        )
      );
      await loadFiles();
      showToast(`Saved ${activeTab.path}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCloseTab = (path: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((t) => t.path !== path);
      if (activeTabPath === path) {
        setActiveTabPath(next[next.length - 1]?.path || "");
      }
      return next;
    });
  };

  const handleCreateFile = async (relPath: string) => {
    const qs = !localPath && workspace ? `?workspace=${encodeURIComponent(workspace)}` : "";
    await apiFetch(`/api/code-studio/file${qs}`, {
      method: "PUT",
      body: JSON.stringify({
        path: relPath,
        content: "",
        local_path: localPath || undefined,
      }),
    });
    await loadFiles();
    await openFileInTab(relPath, true);
  };

  const handleCreateFolder = async (relDir: string) => {
    await apiFetch("/api/code-studio/mkdir", {
      method: "POST",
      body: JSON.stringify({
        workspace: localPath ? undefined : workspace,
        local_path: localPath || undefined,
        rel_dir: relDir,
      }),
    });
    await loadFiles();
    showToast(`Created folder ${relDir}`);
  };

  const handleRenameFile = async (oldPath: string, newPath: string) => {
    await apiFetch("/api/code-studio/rename", {
      method: "POST",
      body: JSON.stringify({
        workspace: localPath ? undefined : workspace,
        local_path: localPath || undefined,
        old_path: oldPath,
        new_path: newPath,
      }),
    });
    setOpenTabs((prev) =>
      prev.map((t) => (t.path === oldPath ? { ...t, path: newPath } : t))
    );
    if (activeTabPath === oldPath) setActiveTabPath(newPath);
    await loadFiles();
  };

  const handleDeleteFile = async (rel: string) => {
    const qs = folderQuery();
    await apiFetch(`/api/code-studio/file?${qs}&path=${encodeURIComponent(rel)}`, {
      method: "DELETE",
    });
    handleCloseTab(rel);
    await loadFiles();
  };

  const handleSearchProject = async (q: string): Promise<SearchHit[]> => {
    const qs = folderQuery();
    const res = await apiFetch<{ matches: SearchHit[] }>(
      `/api/code-studio/search?${qs}&q=${encodeURIComponent(q)}`
    );
    return res.matches;
  };

  // Real-Time Streaming Command Runner (SSE)
  const runStreamingCommand = async (
    command: string,
    onProgress?: (update: { runId?: string; output: string; done?: boolean; exitCode?: number }) => void
  ): Promise<{ exitCode: number; output: string }> => {
    setTerminalOpen(true);
    const logId = `t-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    let accOutput = "";
    let finalExit = 0;
    let activeRunId: string | undefined;

    setTermLogs((prev) => [
      ...prev,
      { id: logId, command, cwd: activeFolderDisplay, running: true, output: "" },
    ]);

    try {
      await streamSSE(
        "/api/code-studio/exec/stream",
        {
          workspace: localPath ? undefined : workspace,
          local_path: localPath || undefined,
          command,
        },
        (evt) => {
          if (evt.type === "started") {
            activeRunId = String(evt.run_id || "");
            setTermLogs((prev) =>
              prev.map((l) => (l.id === logId ? { ...l, runId: activeRunId } : l))
            );
            onProgress?.({ runId: activeRunId, output: accOutput });
          } else if (evt.type === "output" && typeof evt.line === "string") {
            accOutput += evt.line;
            setTermLogs((prev) =>
              prev.map((l) => (l.id === logId ? { ...l, output: accOutput } : l))
            );
            onProgress?.({ runId: activeRunId, output: accOutput });
          } else if (evt.type === "done" || evt.type === "error") {
            finalExit = typeof evt.exit_code === "number" ? evt.exit_code : -1;
            if (evt.error) accOutput += `\n${String(evt.error)}`;
            setTermLogs((prev) =>
              prev.map((l) =>
                l.id === logId
                  ? { ...l, running: false, exit_code: finalExit, output: accOutput }
                  : l
              )
            );
            onProgress?.({ runId: activeRunId, output: accOutput, done: true, exitCode: finalExit });
          }
        }
      );
    } catch (err) {
      finalExit = 1;
      accOutput += `\n${err instanceof Error ? err.message : "Execution error"}`;
      setTermLogs((prev) =>
        prev.map((l) =>
          l.id === logId ? { ...l, running: false, exit_code: 1, output: accOutput } : l
        )
      );
      onProgress?.({ runId: activeRunId, output: accOutput, done: true, exitCode: 1 });
    }

    await loadFiles();
    return { exitCode: finalExit, output: accOutput };
  };

  const handleKillCommand = async (runId?: string) => {
    if (!runId) return;
    await apiFetch(`/api/code-studio/exec/kill/${runId}`, { method: "POST" });
    showToast("Stopped running process");
  };

  const handleRunActiveFile = async () => {
    if (!activeTab) return;
    if (isDirty) await handleSaveTab();
    if (activeTab.path.endsWith(".html")) {
      setCenterMode("html");
      return;
    }
    const cmd = activeTab.path.endsWith(".py")
      ? `python "${activeTab.path}"`
      : activeTab.path.endsWith(".js")
        ? `node "${activeTab.path}"`
        : "";
    if (!cmd) {
      showToast("Use Terminal for this file type");
      return;
    }
    await runStreamingCommand(cmd);
  };

  const handleApproveFiles = async (turnId: string, filesToWrite: ProposedFile[]) => {
    await apiFetch("/api/code-studio/apply-files", {
      method: "POST",
      body: JSON.stringify({
        workspace: localPath ? undefined : workspace,
        local_path: localPath || undefined,
        files: filesToWrite.map((f) => ({ path: f.path, content: f.content })),
      }),
    });
    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId ? { ...t, filesApplied: true, filesUndone: false } : t
      )
    );
    await loadFiles();
    for (const pf of filesToWrite) {
      setOpenTabs((prev) => {
        const exists = prev.some((t) => t.path === pf.path);
        if (exists) {
          return prev.map((t) =>
            t.path === pf.path ? { ...t, content: pf.content, savedContent: pf.content } : t
          );
        }
        return [...prev, { path: pf.path, content: pf.content, savedContent: pf.content }];
      });
    }
    if (filesToWrite[0]) {
      setActiveTabPath(filesToWrite[0].path);
      if (filesToWrite[0].path.endsWith(".html")) setCenterMode("html");
    }
    showToast(`Wrote ${filesToWrite.length} file(s) to PC`);
  };

  const handleUndoFiles = async (turnId: string, filesToRestore: ProposedFile[]) => {
    await apiFetch("/api/code-studio/apply-files", {
      method: "POST",
      body: JSON.stringify({
        workspace: localPath ? undefined : workspace,
        local_path: localPath || undefined,
        files: filesToRestore.map((f) =>
          f.is_new
            ? { path: f.path, delete: "true" }
            : { path: f.path, content: f.previous_content || "" }
        ),
      }),
    });
    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId ? { ...t, filesApplied: false, filesUndone: true } : t
      )
    );
    await loadFiles();
    showToast("Restored previous files on PC");
  };

  const handleApproveCommand = async (turnId: string, cmdId: string, command: string) => {
    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId
          ? {
              ...t,
              commands: t.commands?.map((c) =>
                c.id === cmdId ? { ...c, status: "running", output: "" } : c
              ),
            }
          : t
      )
    );

    const res = await runStreamingCommand(command, (upd) => {
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                commands: t.commands?.map((c) =>
                  c.id === cmdId
                    ? {
                        ...c,
                        runId: upd.runId ?? c.runId,
                        output: upd.output,
                        status: upd.done ? "done" : "running",
                        exitCode: upd.exitCode ?? c.exitCode,
                      }
                    : c
                ),
              }
            : t
        )
      );
    });

    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId
          ? {
              ...t,
              commands: t.commands?.map((c) =>
                c.id === cmdId
                  ? { ...c, status: "done", exitCode: res.exitCode, output: res.output }
                  : c
              ),
            }
          : t
      )
    );
  };

  const handleRejectCommand = (turnId: string, cmdId: string) => {
    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId
          ? {
              ...t,
              commands: t.commands?.map((c) =>
                c.id === cmdId ? { ...c, status: "rejected" } : c
              ),
            }
          : t
      )
    );
  };

  const sendAgentPrompt = async (textOverride?: string) => {
    const content = (textOverride ?? prompt).trim();
    if (!content || streaming || !agentModel) return;

    const userTurn: AgentTurn = { id: `u-${Date.now()}`, role: "user", content };
    setTurns((prev) => [...prev, userTurn]);
    setPrompt("");
    setStreaming(true);
    setStreamingText("");

    let accText = "";
    try {
      await streamSSE(
        "/api/code-studio/agent/stream",
        {
          workspace: localPath ? undefined : workspace,
          local_path: localPath || undefined,
          prompt: content,
          history: turns.slice(-6).map((t) => ({ role: t.role, content: t.content })),
          active_file: activeTab?.path || undefined,
          model: agentModel,
          auto_apply: autoWriteFiles,
        },
        (evt) => {
          if (evt.type === "token" && typeof evt.delta === "string") {
            accText += evt.delta;
            setStreamingText(accText);
          } else if (evt.type === "done") {
            const pfiles = (evt.files as ProposedFile[]) || [];
            const psteps = (evt.steps as string[]) || [];
            const pcmdsRaw = (evt.commands as string[]) || [];
            const turnId = `a-${Date.now()}`;
            const cmdObjs: CommandProposal[] = pcmdsRaw.map((c, idx) => ({
              id: `${turnId}-cmd-${idx}`,
              command: c,
              status: "pending",
            }));

            const cleanProse = accText
              .replace(/<<<FILE:[\s\S]*?<<<END_FILE>>>/g, "")
              .replace(/<<<CMD:[^\n>]+>>>/g, "")
              .replace(/<<<STEP:[^\n>]+>>>/g, "")
              .trim();

            const aiTurn: AgentTurn = {
              id: turnId,
              role: "assistant",
              content:
                cleanProse ||
                (pfiles.length
                  ? `Prepared ${pfiles.length} file(s)${cmdObjs.length ? ` and ${cmdObjs.length} command(s)` : ""}.`
                  : "Done."),
              steps: psteps,
              files: pfiles,
              filesApplied: Boolean(evt.auto_applied && pfiles.length > 0),
              commands: cmdObjs,
              model: String(evt.model || agentModel),
            };
            setTurns((prev) => [...prev, aiTurn]);
            setStreamingText("");

            if (evt.auto_applied && pfiles.length > 0) {
              void loadFiles().then(() => {
                setOpenTabs((prev) => {
                  let next = [...prev];
                  for (const pf of pfiles) {
                    next = next.filter((t) => t.path !== pf.path);
                    next.push({ path: pf.path, content: pf.content, savedContent: pf.content });
                  }
                  return next;
                });
                setActiveTabPath(pfiles[0].path);
                if (pfiles[0].path.endsWith(".html")) setCenterMode("html");
              });
              showToast(`Auto-wrote ${pfiles.length} file(s) to PC`);
            }

            if (alwaysAllowCmds && cmdObjs.length > 0) {
              void (async () => {
                for (const c of cmdObjs) {
                  await handleApproveCommand(turnId, c.id, c.command);
                }
              })();
            }
          } else if (evt.type === "error") {
            setTurns((prev) => [
              ...prev,
              { id: `e-${Date.now()}`, role: "assistant", content: `**Error:** ${String(evt.error)}` },
            ]);
          }
        }
      );
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: `**Error:** ${err instanceof Error ? err.message : "Agent request failed."}`,
        },
      ]);
    } finally {
      setStreaming(false);
      setStreamingText("");
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#f8f9fc] dark:bg-[#0d0e13]">
      {/* Compact Single-Row IDE Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#13151c] px-3.5 py-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setExplorerOpen((o) => !o)}
            title="Toggle File Explorer & Search"
            className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition cursor-pointer ${
              explorerOpen
                ? "bg-[#5b5ce6]/12 text-[#5b5ce6]"
                : "border border-[#e5e7eb] dark:border-white/12 text-[#5a5f6d] hover:text-[#111217] dark:hover:text-white"
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>Files</span>
          </button>
          <span className="text-xs font-bold tracking-tight">ZOONIE Code</span>
          <span className="hidden sm:inline-flex items-center rounded-full bg-[#5b5ce6]/10 px-2 py-0.5 text-[10px] font-semibold text-[#5b5ce6]">
            Agent IDE
          </span>
        </div>

        {/* Direct PC Folder Bar + Native Browse Button */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleOpenPcFolder(pcPathInput);
          }}
          className="flex flex-1 max-w-xl items-center gap-1.5"
        >
          <div className="relative flex-1">
            <HardDrive className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#5b5ce6]" />
            <input
              value={pcPathInput}
              onChange={(e) => setPcPathInput(e.target.value)}
              placeholder="PC folder path (e.g. D:\my-app)"
              className="h-7 w-full rounded-lg border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0d0e13] pl-8 pr-2.5 font-mono text-[11px] outline-none focus:border-[#5b5ce6]"
            />
          </div>
          <button
            type="submit"
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#111217] dark:bg-white px-2.5 text-[11px] font-semibold text-white dark:text-[#111217] hover:opacity-90 cursor-pointer shrink-0"
          >
            <FolderOpen className="h-3 w-3" /> Open
          </button>
          <button
            type="button"
            disabled={browsing}
            onClick={() => void handleBrowseNativeFolder()}
            title="Pick any folder on your PC using native Windows dialog"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#e5e7eb] dark:border-white/12 bg-white dark:bg-[#171921] px-2.5 text-[11px] font-medium hover:border-[#5b5ce6] hover:text-[#5b5ce6] disabled:opacity-50 cursor-pointer shrink-0"
          >
            {browsing ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <FolderSearch className="h-3 w-3" />
            )}
            <span className="hidden sm:inline">Browse PC</span>
          </button>
        </form>

        <div className="flex items-center gap-1.5">
          {toast && (
            <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
              {toast}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium ${
              alwaysAllowCmds
                ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                : "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            }`}
          >
            <ShieldCheck className="h-3 w-3" />
            <span>{alwaysAllowCmds ? "Auto-Run" : "Ask to Continue"}</span>
          </span>
        </div>
      </div>

      {/* Slim Quick Folder Bar */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto border-b border-[#e5e7eb]/70 dark:border-white/8 bg-[#fafafb] dark:bg-[#101218] px-3.5 py-1 text-[10.5px]">
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[#8b91a0] font-medium">Folders:</span>
          {suggestedPaths.map((sp) => (
            <button
              key={sp}
              type="button"
              onClick={() => void handleOpenPcFolder(sp)}
              className="rounded-md border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#171921] px-2 py-0.5 font-mono text-[10px] hover:border-[#5b5ce6] hover:text-[#5b5ce6] cursor-pointer"
            >
              {sp}
            </button>
          ))}
          {workspaces.slice(0, 2).map((ws) => (
            <button
              key={ws}
              type="button"
              onClick={() => {
                setLocalPath("");
                setWorkspace(ws);
              }}
              className={`rounded-md border px-2 py-0.5 text-[10px] cursor-pointer ${
                !localPath && workspace === ws
                  ? "border-[#5b5ce6] bg-[#5b5ce6]/10 text-[#5b5ce6] font-semibold"
                  : "border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#171921]"
              }`}
            >
              {ws}
            </button>
          ))}
        </div>
        {folderError && (
          <span className="text-red-500 font-medium flex items-center gap-1 shrink-0">
            <AlertTriangle className="h-3 w-3" /> {folderError}
          </span>
        )}
      </div>

      {/* Side-by-Side 3-Pane IDE Workbench */}
      <div className="flex flex-1 min-h-0 flex-col md:flex-row overflow-hidden">
        {/* LEFT: Nested File Explorer & Project Search */}
        {explorerOpen && (
          <div className="w-full md:w-[190px] lg:w-[215px] shrink-0 border-b md:border-b-0 md:border-r border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#13151c] max-h-48 md:max-h-none overflow-hidden">
            <FileTree
              files={files}
              activePath={activeTabPath}
              onSelectFile={(p) => void openFileInTab(p)}
              onCreateFile={handleCreateFile}
              onCreateFolder={handleCreateFolder}
              onRenameFile={handleRenameFile}
              onDeleteFile={handleDeleteFile}
              onRefresh={() => loadFiles()}
              onSearch={handleSearchProject}
            />
          </div>
        )}

        {/* CENTER: Multi-Tab Editor + Live HTML/URL Preview + Streaming PC Terminal */}
        <div className="flex flex-1 min-w-0 flex-col min-h-0 overflow-hidden border-b md:border-b-0 md:border-r border-[#e5e7eb] dark:border-white/10">
          {/* Multi-Tab Strip + Actions */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#15171e] px-2.5 py-1.5 text-xs">
            <div className="flex items-center gap-1 overflow-x-auto max-w-full">
              {openTabs.map((tab) => {
                const active = tab.path === activeTabPath && centerMode === "editor";
                const dirtyDot = tab.content !== tab.savedContent;
                return (
                  <div
                    key={tab.path}
                    onClick={() => {
                      setActiveTabPath(tab.path);
                      setCenterMode("editor");
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer shrink-0 ${
                      active
                        ? "bg-[#111217] dark:bg-white text-white dark:text-[#111217]"
                        : "bg-[#f3f4f6] dark:bg-white/6 text-[#5a5f6d] dark:text-[#a1a7b5] hover:text-[#111217] dark:hover:text-white"
                    }`}
                  >
                    <span className="truncate max-w-[120px]">
                      {tab.path.split("/").pop()} {dirtyDot ? "•" : ""}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCloseTab(tab.path);
                      }}
                      className="rounded p-0.5 hover:bg-black/20 cursor-pointer"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                );
              })}

              {activeTab?.path.endsWith(".html") && (
                <button
                  type="button"
                  onClick={() => setCenterMode("html")}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium cursor-pointer shrink-0 ${
                    centerMode === "html"
                      ? "bg-[#5b5ce6] text-white"
                      : "text-[#5a5f6d] hover:bg-[#f3f4f6] dark:hover:bg-white/6"
                  }`}
                >
                  <Eye className="h-3 w-3" /> HTML
                </button>
              )}

              <button
                type="button"
                onClick={() => setCenterMode("url")}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium cursor-pointer shrink-0 ${
                  centerMode === "url"
                    ? "bg-[#5b5ce6] text-white"
                    : "text-[#5a5f6d] hover:bg-[#f3f4f6] dark:hover:bg-white/6"
                }`}
              >
                <Globe className="h-3 w-3" /> Browser
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={!isDirty || saving}
                onClick={() => void handleSaveTab()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#e5e7eb] dark:border-white/12 px-2 py-1 text-[11px] font-medium disabled:opacity-40 cursor-pointer"
              >
                <Save className="h-3 w-3" /> Save
              </button>
              <button
                type="button"
                disabled={!activeTab}
                onClick={() => void handleRunActiveFile()}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-40 cursor-pointer"
              >
                <Play className="h-3 w-3 fill-current" /> Run
              </button>
              <button
                type="button"
                onClick={() => setTerminalOpen((o) => !o)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                  terminalOpen
                    ? "border-[#5b5ce6] bg-[#5b5ce6]/10 text-[#5b5ce6]"
                    : "border-[#e5e7eb] dark:border-white/12 text-[#5a5f6d]"
                }`}
              >
                <Terminal className="h-3 w-3" />
              </button>
            </div>
          </div>

          {/* Editor / HTML Preview / Live Localhost Browser Area */}
          <div className="flex-1 min-h-0 flex flex-col bg-[#12141c]">
            {centerMode === "html" && activeTab?.path.endsWith(".html") ? (
              <iframe
                title="Live HTML Preview"
                sandbox="allow-scripts"
                srcDoc={activeTab.content}
                className="h-full w-full bg-white"
              />
            ) : centerMode === "url" ? (
              <div className="flex h-full flex-col bg-white dark:bg-[#13151c]">
                <div className="flex items-center gap-1.5 border-b border-[#e5e7eb] dark:border-white/10 p-2 text-xs">
                  <input
                    value={previewUrl}
                    onChange={(e) => setPreviewUrl(e.target.value)}
                    placeholder="http://localhost:3000"
                    className="h-7 flex-1 rounded-lg border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0d0e13] px-2.5 font-mono text-[11px] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setPreviewReloadKey((k) => k + 1)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#e5e7eb] dark:border-white/12 px-2.5 text-[11px] font-medium cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" /> Reload
                  </button>
                </div>
                <iframe
                  key={previewReloadKey}
                  title="Localhost App Preview"
                  src={previewUrl}
                  className="flex-1 w-full bg-white"
                />
              </div>
            ) : activeTab ? (
              <textarea
                value={activeTab.content}
                onChange={(e) => {
                  const val = e.target.value;
                  setOpenTabs((prev) =>
                    prev.map((t) => (t.path === activeTab.path ? { ...t, content: val } : t))
                  );
                }}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                    e.preventDefault();
                    void handleSaveTab();
                  }
                }}
                spellCheck={false}
                className="h-full w-full resize-none bg-[#12141c] p-4 font-mono text-[13px] leading-relaxed text-gray-100 outline-none"
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-gray-400">
                <Code2 className="h-8 w-8 text-indigo-400/50 mb-2" />
                <p className="font-semibold text-gray-200">ZOONIE Code Workbench</p>
                <p className="mt-1 max-w-xs text-[11px]">
                  Open a file from the Explorer or ask ZOONIE Agent on the right to build directly onto your PC.
                </p>
              </div>
            )}
          </div>

          {/* Real-Time Streaming Integrated PC Terminal */}
          {terminalOpen && (
            <div className="flex h-44 flex-col border-t border-white/10 bg-[#0b0d12] text-gray-200">
              <div className="flex items-center justify-between border-b border-white/8 px-3 py-1 text-[11px]">
                <span className="flex items-center gap-1.5 font-mono text-gray-400 truncate">
                  <Terminal className="h-3 w-3 text-[#818cf8]" />
                  <span className="truncate">PS {activeFolderDisplay}</span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {termLogs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTermLogs([])}
                      className="text-gray-500 hover:text-white cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setTerminalOpen(false)}
                    className="text-gray-500 hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2.5 font-mono text-[11px] space-y-2">
                {termLogs.length === 0 ? (
                  <p className="text-gray-500">
                    Live streaming PC terminal ready (`npm install`, `pip install`, `python`, `pytest`, `git`).
                  </p>
                ) : (
                  termLogs.map((log) => (
                    <div key={log.id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-indigo-300">
                        <span className="truncate">$ {log.command}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          {log.running ? (
                            <button
                              type="button"
                              onClick={() => void handleKillCommand(log.runId)}
                              className="inline-flex items-center gap-1 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-300 hover:bg-red-500/35 cursor-pointer"
                            >
                              <Square className="h-2.5 w-2.5 fill-current" /> Stop
                            </button>
                          ) : (
                            <span
                              className={`text-[10px] ${
                                log.exit_code === 0 ? "text-emerald-400" : "text-red-400"
                              }`}
                            >
                              exit {log.exit_code}
                            </span>
                          )}
                        </div>
                      </div>
                      {log.output && (
                        <pre className="whitespace-pre-wrap text-gray-200">{log.output}</pre>
                      )}
                      {!log.running && log.exit_code !== 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            void sendAgentPrompt(
                              `Fix this error from running \`${log.command}\`:\n${log.output.slice(-2000)}`
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-md bg-red-500/20 px-2 py-0.5 text-[10px] font-sans font-medium text-red-300 hover:bg-red-500/30 cursor-pointer"
                        >
                          <Sparkles className="h-3 w-3" /> Send Error to ZOONIE Agent &amp; Fix
                        </button>
                      )}
                    </div>
                  ))
                )}
                <div ref={termBottomRef} />
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!termInput.trim()) return;
                  const c = termInput.trim();
                  setTermInput("");
                  void runStreamingCommand(c);
                }}
                className="flex items-center gap-2 border-t border-white/10 px-3 py-1.5"
              >
                <span className="font-mono text-xs text-indigo-400">&gt;</span>
                <input
                  value={termInput}
                  onChange={(e) => setTermInput(e.target.value)}
                  placeholder="Run command on PC (npm install, pip install, python ...)"
                  className="flex-1 bg-transparent font-mono text-xs text-white placeholder:text-gray-600 outline-none"
                />
              </form>
            </div>
          )}
        </div>

        {/* RIGHT: ZOONIE Agent Side Panel (Steps, Diffs, Ask-to-Continue Streaming Commands) */}
        <div className="flex w-full md:w-[300px] lg:w-[350px] xl:w-[400px] shrink-0 flex-col min-h-0 bg-white dark:bg-[#15171e]">
          <div className="border-b border-[#e5e7eb] dark:border-white/10 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-bold text-[#5b5ce6]">
                <Sparkles className="h-3.5 w-3.5" /> ZOONIE Agent
              </span>
              <select
                value={agentModel}
                onChange={(e) => setAgentModel(e.target.value)}
                className="h-7 max-w-[170px] rounded-lg border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0d0e13] px-2 text-[11px] font-mono outline-none"
              >
                {chatModels.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5a5f6d] dark:text-[#9ca3af]">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoWriteFiles}
                  onChange={(e) => setAutoWriteFiles(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#5b5ce6]"
                />
                <span>Auto-write files</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={alwaysAllowCmds}
                  onChange={(e) => setAlwaysAllowCmds(e.target.checked)}
                  className="h-3.5 w-3.5 accent-amber-500"
                />
                <span>Always allow commands</span>
              </label>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
            {turns.length === 0 && !streaming && (
              <div className="space-y-2 text-[#5a5f6d] dark:text-[#9ca3af]">
                <p className="font-semibold text-[#111217] dark:text-white">
                  Autonomous Coding on Your PC:
                </p>
                {[
                  "Build an Express.js REST API in server.js with package.json and propose npm install express",
                  "Build an interactive task manager app in index.html with localStorage and dark mode",
                  "Create a Python calculator module calc.py + test_calc.py and propose running pytest",
                ].map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setPrompt(ex)}
                    className="block w-full rounded-xl border border-[#e5e7eb] dark:border-white/10 p-2.5 text-left hover:border-[#5b5ce6] transition cursor-pointer"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            )}

            {turns.map((turn) => (
              <div key={turn.id} className="space-y-2.5">
                {turn.role === "user" ? (
                  <div className="ml-6 rounded-2xl bg-[#ececf1] dark:bg-[#2a2d37] px-3.5 py-2 text-[#0d0d0d] dark:text-white">
                    {turn.content}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {turn.steps && turn.steps.length > 0 && (
                      <div className="rounded-xl border border-[#e5e7eb] dark:border-white/10 bg-[#f8f9fc] dark:bg-[#0d0e13] p-2.5 space-y-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#8b91a0]">
                          Steps
                        </p>
                        {turn.steps.map((s, i) => (
                          <div key={i} className="flex items-center gap-1.5 text-[11px]">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                            <span>{s}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {turn.content && <MarkdownRenderer content={turn.content} />}

                    {turn.files && turn.files.length > 0 && (
                      <DiffCard
                        files={turn.files}
                        applied={Boolean(turn.filesApplied)}
                        undone={Boolean(turn.filesUndone)}
                        onInspectFile={(pf) => {
                          setOpenTabs((prev) => {
                            if (prev.some((t) => t.path === pf.path)) return prev;
                            return [
                              ...prev,
                              {
                                path: pf.path,
                                content: pf.content,
                                savedContent: pf.previous_content || "",
                              },
                            ];
                          });
                          setActiveTabPath(pf.path);
                          setCenterMode("editor");
                        }}
                        onApprove={() => handleApproveFiles(turn.id, turn.files || [])}
                        onUndo={() => handleUndoFiles(turn.id, turn.files || [])}
                      />
                    )}

                    {turn.commands && turn.commands.length > 0 && (
                      <div className="space-y-2">
                        {turn.commands.map((cmd) => (
                          <div
                            key={cmd.id}
                            className="rounded-2xl border border-amber-500/35 bg-amber-500/6 p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                <ShieldAlert className="h-3.5 w-3.5" />
                                {cmd.status === "pending"
                                  ? "Ask to Continue — Run on PC?"
                                  : cmd.status === "running"
                                    ? "Running live on your PC..."
                                    : cmd.status === "rejected"
                                      ? "Rejected"
                                      : `Finished (exit ${cmd.exitCode})`}
                              </span>
                              {cmd.status === "running" && cmd.runId && (
                                <button
                                  type="button"
                                  onClick={() => void handleKillCommand(cmd.runId)}
                                  className="inline-flex items-center gap-1 rounded-md bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold text-red-600 dark:text-red-400 cursor-pointer"
                                >
                                  <Square className="h-2.5 w-2.5 fill-current" /> Stop
                                </button>
                              )}
                            </div>

                            <pre className="overflow-x-auto rounded-xl bg-[#0b0d12] px-3 py-2 font-mono text-[11px] text-amber-200">
                              $ {cmd.command}
                            </pre>

                            {cmd.status === "pending" && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleApproveCommand(turn.id, cmd.id, cmd.command)
                                  }
                                  className="flex-1 inline-flex h-8 items-center justify-center gap-1 rounded-xl bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                                >
                                  <Play className="h-3 w-3 fill-current" /> Approve &amp; Run
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRejectCommand(turn.id, cmd.id)}
                                  className="inline-flex h-8 items-center justify-center rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#171921] px-3 text-xs font-medium hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                                >
                                  Reject
                                </button>
                              </div>
                            )}

                            {cmd.output && (
                              <pre className="max-h-28 overflow-auto rounded-lg bg-[#0b0d12] p-2 font-mono text-[10.5px] text-gray-200 whitespace-pre-wrap">
                                {cmd.output}
                              </pre>
                            )}

                            {cmd.status === "done" && (
                              <button
                                type="button"
                                onClick={() =>
                                  void sendAgentPrompt(
                                    cmd.exitCode === 0
                                      ? `Command \`${cmd.command}\` succeeded:\n${(cmd.output || "").slice(-1200)}\nContinue with the next step.`
                                      : `Command \`${cmd.command}\` failed (exit ${cmd.exitCode}):\n${(cmd.output || "").slice(-1600)}\nPlease fix the error.`
                                  )
                                }
                                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                                  cmd.exitCode === 0
                                    ? "bg-[#5b5ce6]/12 text-[#5b5ce6] hover:bg-[#5b5ce6]/20"
                                    : "bg-red-500/15 text-red-600 dark:text-red-400 hover:bg-red-500/25"
                                }`}
                              >
                                <ArrowRight className="h-3 w-3" />
                                {cmd.exitCode === 0
                                  ? "Continue Agent"
                                  : "Send Error & Auto-Fix"}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {streaming && (
              <div className="space-y-2 rounded-2xl border border-[#5b5ce6]/30 bg-[#5b5ce6]/5 p-3">
                <div className="flex items-center gap-2 text-[#5b5ce6] font-semibold">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>ZOONIE Agent coding with {agentModel}...</span>
                </div>
                {streamingText && (
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[10.5px] text-[#5a5f6d] dark:text-[#a1a7b5]">
                    {streamingText.slice(-700)}
                  </pre>
                )}
              </div>
            )}

            <div ref={agentEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendAgentPrompt();
            }}
            className="border-t border-[#e5e7eb] dark:border-white/10 p-3 space-y-2"
          >
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendAgentPrompt();
                }
              }}
              placeholder="Ask ZOONIE Agent to build, install packages, search, or fix code..."
              className="w-full resize-none rounded-xl border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0d0e13] p-2.5 text-xs outline-none focus:border-[#5b5ce6]"
            />
            <div className="flex items-center justify-between gap-2">
              {turns.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTurns([])}
                  className="text-[11px] text-[#8b91a0] hover:text-[#111217] dark:hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              )}
              <button
                type="submit"
                disabled={streaming || !prompt.trim() || !agentModel}
                className="ml-auto flex h-8 items-center justify-center gap-1.5 rounded-xl bg-[#5b5ce6] px-4 text-xs font-semibold text-white hover:bg-[#4a4bd4] disabled:opacity-45 cursor-pointer"
              >
                {streaming ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Working...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" /> Run Agent
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
