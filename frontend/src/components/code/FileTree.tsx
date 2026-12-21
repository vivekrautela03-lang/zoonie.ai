"use client";

import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Edit2,
  FileCode2,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";

export interface WsFile {
  path: string;
  size_bytes: number;
  ext: string;
}

export interface SearchHit {
  path: string;
  line: number;
  text: string;
}

interface TreeNode {
  name: string;
  fullPath: string;
  isDir: boolean;
  children: TreeNode[];
}

function buildTree(files: WsFile[]): TreeNode[] {
  const root: TreeNode = { name: "", fullPath: "", isDir: true, children: [] };
  for (const f of files) {
    const parts = f.path.split("/");
    let cur = root;
    let acc = "";
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      acc = acc ? `${acc}/${part}` : part;
      const isDir = i < parts.length - 1;
      let next = cur.children.find((c) => c.name === part && c.isDir === isDir);
      if (!next) {
        next = { name: part, fullPath: acc, isDir, children: [] };
        cur.children.push(next);
      }
      cur = next;
    }
  }
  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    nodes.forEach((n) => sortNodes(n.children));
  };
  sortNodes(root.children);
  return root.children;
}

interface FileTreeProps {
  files: WsFile[];
  activePath: string;
  onSelectFile: (path: string) => void;
  onCreateFile: (path: string) => Promise<void>;
  onCreateFolder: (relDir: string) => Promise<void>;
  onRenameFile: (oldPath: string, newPath: string) => Promise<void>;
  onDeleteFile: (path: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onSearch: (q: string) => Promise<SearchHit[]>;
}

export function FileTree({
  files,
  activePath,
  onSelectFile,
  onCreateFile,
  onCreateFolder,
  onRenameFile,
  onDeleteFile,
  onRefresh,
  onSearch,
}: FileTreeProps) {
  const [tab, setTab] = useState<"files" | "search">("files");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [creating, setCreating] = useState<"file" | "folder" | null>(null);
  const [createValue, setCreateValue] = useState("");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const [searchQ, setSearchQ] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  const tree = useMemo(() => buildTree(files), [files]);

  const toggleDir = (fullPath: string) => {
    setExpanded((prev) => ({ ...prev, [fullPath]: prev[fullPath] === undefined ? false : !prev[fullPath] }));
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = createValue.trim();
    if (!val) return;
    if (creating === "file") await onCreateFile(val);
    else if (creating === "folder") await onCreateFolder(val);
    setCreateValue("");
    setCreating(null);
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQ.trim()) {
      setSearchHits([]);
      return;
    }
    setSearching(true);
    try {
      const hits = await onSearch(searchQ.trim());
      setSearchHits(hits);
    } finally {
      setSearching(false);
    }
  };

  const renderNodes = (nodes: TreeNode[], depth = 0) =>
    nodes.map((node) => {
      const isOpen = expanded[node.fullPath] !== false;
      if (node.isDir) {
        return (
          <div key={node.fullPath}>
            <button
              type="button"
              onClick={() => toggleDir(node.fullPath)}
              style={{ paddingLeft: `${depth * 12 + 6}px` }}
              className="flex w-full items-center gap-1.5 rounded-lg py-1 pr-2 text-xs text-[#4b5563] dark:text-[#a1a7b5] hover:bg-[#f3f4f6] dark:hover:bg-white/6 cursor-pointer"
            >
              {isOpen ? (
                <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0 opacity-60" />
              )}
              {isOpen ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#5b5ce6]" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-[#5b5ce6]" />
              )}
              <span className="truncate font-medium">{node.name}</span>
            </button>
            {isOpen && renderNodes(node.children, depth + 1)}
          </div>
        );
      }

      const isSelected = activePath === node.fullPath;
      return (
        <div
          key={node.fullPath}
          onClick={() => onSelectFile(node.fullPath)}
          style={{ paddingLeft: `${depth * 12 + 10}px` }}
          className={`group flex items-center justify-between gap-1 rounded-lg py-1 pr-1.5 text-xs cursor-pointer ${
            isSelected
              ? "bg-[#5b5ce6]/12 font-semibold text-[#5b5ce6]"
              : "text-[#4b5563] dark:text-[#9ca3af] hover:bg-[#f3f4f6] dark:hover:bg-white/6"
          }`}
        >
          {renamingPath === node.fullPath ? (
            <input
              autoFocus
              value={renameValue}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && renameValue.trim()) {
                  void onRenameFile(node.fullPath, renameValue.trim());
                  setRenamingPath(null);
                }
                if (e.key === "Escape") setRenamingPath(null);
              }}
              onBlur={() => setRenamingPath(null)}
              className="w-full rounded border border-[#5b5ce6] bg-white dark:bg-[#0d0e13] px-1.5 py-0.5 text-xs outline-none"
            />
          ) : (
            <span className="flex items-center gap-1.5 truncate">
              <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-80" />
              <span className="truncate">{node.name}</span>
            </span>
          )}

          <div
            className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              title="Rename"
              onClick={() => {
                setRenamingPath(node.fullPath);
                setRenameValue(node.fullPath);
              }}
              className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            >
              <Edit2 className="h-2.5 w-2.5" />
            </button>
            <button
              type="button"
              title="Delete"
              onClick={() => void onDeleteFile(node.fullPath)}
              className="rounded p-0.5 hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
            >
              <Trash2 className="h-2.5 w-2.5" />
            </button>
          </div>
        </div>
      );
    });

  return (
    <div className="flex h-full flex-col">
      {/* Mini Tab Strip: Files | Search */}
      <div className="flex items-center justify-between border-b border-[#e5e7eb]/70 dark:border-white/8 px-2 py-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab("files")}
            className={`rounded-md px-2 py-0.5 text-[10.5px] font-semibold cursor-pointer ${
              tab === "files"
                ? "bg-[#5b5ce6]/12 text-[#5b5ce6]"
                : "text-[#8b91a0] hover:text-[#111217] dark:hover:text-white"
            }`}
          >
            Files ({files.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("search")}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-semibold cursor-pointer ${
              tab === "search"
                ? "bg-[#5b5ce6]/12 text-[#5b5ce6]"
                : "text-[#8b91a0] hover:text-[#111217] dark:hover:text-white"
            }`}
          >
            <Search className="h-2.5 w-2.5" /> Search
          </button>
        </div>

        {tab === "files" && (
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setCreating((c) => (c === "file" ? null : "file"))}
              title="New File"
              className="rounded p-1 text-[#5a5f6d] hover:bg-[#f3f4f6] dark:hover:bg-white/8 cursor-pointer"
            >
              <FilePlus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCreating((c) => (c === "folder" ? null : "folder"))}
              title="New Folder"
              className="rounded p-1 text-[#5a5f6d] hover:bg-[#f3f4f6] dark:hover:bg-white/8 cursor-pointer"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void onRefresh()}
              title="Refresh"
              className="rounded p-1 text-[#5a5f6d] hover:bg-[#f3f4f6] dark:hover:bg-white/8 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {tab === "files" ? (
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {creating && (
            <form onSubmit={handleCreateSubmit} className="mb-1.5">
              <input
                autoFocus
                value={createValue}
                onChange={(e) => setCreateValue(e.target.value)}
                onBlur={() => setCreating(null)}
                placeholder={creating === "file" ? "src/app.py" : "src/components"}
                className="h-7 w-full rounded-lg border border-[#5b5ce6] bg-white dark:bg-[#0d0e13] px-2 text-xs outline-none"
              />
            </form>
          )}

          {tree.length === 0 ? (
            <p className="px-2 py-4 text-[11px] text-[#8b91a0]">
              Empty folder. Ask ZOONIE Agent to scaffold a project here!
            </p>
          ) : (
            renderNodes(tree)
          )}
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden p-2 space-y-2">
          <form onSubmit={handleSearchSubmit}>
            <input
              autoFocus
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Find text across project..."
              className="h-7 w-full rounded-lg border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0d0e13] px-2.5 text-xs outline-none focus:border-[#5b5ce6]"
            />
          </form>
          <div className="flex-1 overflow-y-auto space-y-1">
            {searching ? (
              <p className="px-1 text-[11px] text-[#8b91a0]">Searching files...</p>
            ) : searchHits.length === 0 ? (
              <p className="px-1 text-[11px] text-[#8b91a0]">
                {searchQ ? "No matches found." : "Press Enter to search across your PC folder."}
              </p>
            ) : (
              searchHits.map((h, i) => (
                <button
                  key={`${h.path}-${h.line}-${i}`}
                  type="button"
                  onClick={() => onSelectFile(h.path)}
                  className="block w-full rounded-lg border border-transparent bg-[#f8f9fc] dark:bg-[#0d0e13] p-1.5 text-left hover:border-[#5b5ce6] cursor-pointer"
                >
                  <p className="truncate font-mono text-[10.5px] font-semibold text-[#5b5ce6]">
                    {h.path}:{h.line}
                  </p>
                  <p className="truncate font-mono text-[10px] text-[#5a5f6d] dark:text-[#9ca3af]">
                    {h.text}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
