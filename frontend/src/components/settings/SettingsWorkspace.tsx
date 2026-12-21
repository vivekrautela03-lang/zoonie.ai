"use client";

import React, { useEffect, useState } from "react";
import {
  Brain,
  Cpu,
  Download,
  HardDrive,
  KeyRound,
  Lock,
  Mic,
  Palette,
  Save,
  Settings,
  Terminal,
  Trash2,
  Upload,
  WifiOff,
} from "lucide-react";
import { API_BASE, apiFetch, getStoredToken } from "@/lib/api";
import { useTheme } from "@/components/ThemeProvider";
import { useAuth } from "@/stores/AuthContext";

const TABS = [
  { id: "general", label: "General", icon: Settings },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "ai_config", label: "AI Configuration", icon: Cpu },
  { id: "memory", label: "Memory", icon: Brain },
  { id: "voice", label: "Voice", icon: Mic },
  { id: "storage", label: "Storage & Backup", icon: HardDrive },
  { id: "privacy", label: "Privacy & Security", icon: Lock },
  { id: "network", label: "Network & Offline", icon: WifiOff },
  { id: "advanced", label: "Advanced & Logs", icon: Terminal },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function SettingsWorkspace() {
  const { theme, setTheme } = useTheme();
  const { user, refreshUser } = useAuth();

  const [tab, setTab] = useState<TabId>("general");
  const [settings, setSettings] = useState<Record<string, Record<string, unknown>> | null>(null);
  const [sessions, setSessions] = useState<
    Array<{ id: string; device_label: string; last_active_at: string; is_current: boolean }>
  >([]);
  const [logs, setLogs] = useState<
    Array<{ timestamp: string; level: string; component: string; message: string }>
  >([]);
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");

  // Profile fields
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [email, setEmail] = useState(user?.email || "");

  // Backup / restore state
  const [backupPass, setBackupPass] = useState("");
  const [restorePass, setRestorePass] = useState("");
  const [regenPass, setRegenPass] = useState("");
  const [newRecoveryKey, setNewRecoveryKey] = useState("");

  const notify = (msg: string) => {
    setToast(msg);
    setError("");
    setTimeout(() => setToast(""), 2800);
  };

  const loadSettings = async () => {
    const [s, sess, lg] = await Promise.all([
      apiFetch<Record<string, Record<string, unknown>>>("/api/system/settings"),
      apiFetch<{ sessions: Array<{ id: string; device_label: string; last_active_at: string; is_current: boolean }> }>("/api/auth/sessions"),
      apiFetch<{ logs: Array<{ timestamp: string; level: string; component: string; message: string }> }>("/api/system/logs"),
    ]);
    setSettings(s);
    setSessions(sess.sessions);
    setLogs(lg.logs);
  };

  useEffect(() => {
    void loadSettings();
  }, []);

  const saveCategory = async (category: string, values: Record<string, unknown>) => {
    try {
      await apiFetch("/api/system/settings", {
        method: "PUT",
        body: JSON.stringify({ category, values }),
      });
      await loadSettings();
      notify(`Saved ${category.replace("_", " ")} settings.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings.");
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/auth/profile", {
        method: "PATCH",
        body: JSON.stringify({ full_name: fullName, email }),
      });
      await refreshUser();
      notify("Profile updated locally.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update profile.");
    }
  };

  const handleDownloadBackup = async () => {
    if (backupPass.length < 6) return setError("Backup passphrase must be at least 6 characters.");
    setError("");
    const token = getStoredToken();
    const res = await fetch(`${API_BASE}/api/system/backup`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      credentials: "include",
      body: JSON.stringify({ passphrase: backupPass }),
    });
    if (!res.ok) return setError("Encrypted backup creation failed.");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `zoonie-encrypted-backup.zbk`;
    a.click();
    URL.revokeObjectURL(url);
    notify("Encrypted .zbk backup saved locally and downloaded.");
  };

  const handleRestoreBackup = async (file: File | undefined) => {
    if (!file) return;
    if (restorePass.length < 6) return setError("Enter the backup passphrase first.");
    const fd = new FormData();
    fd.append("passphrase", restorePass);
    fd.append("file", file);
    try {
      const res = await apiFetch<{ restored: { projects: number; conversations: number; memories: number } }>(
        "/api/system/restore",
        { method: "POST", body: fd }
      );
      notify(
        `Restored ${res.restored.conversations} chats, ${res.restored.projects} projects, ${res.restored.memories} memories.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Restore failed.");
    }
  };

  const handleExportJson = async () => {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE}/api/system/export`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: "include",
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `zoonie-${user?.username || "user"}-export.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRegenKey = async () => {
    setError("");
    try {
      const res = await apiFetch<{ recovery_key: string }>("/api/auth/recovery-key/regenerate", {
        method: "POST",
        body: JSON.stringify({ current_password: regenPass }),
      });
      setNewRecoveryKey(res.recovery_key);
      setRegenPass("");
      notify("New offline recovery key generated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rotate recovery key.");
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#fafafb] dark:bg-[#141519] p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
            <p className="text-sm text-[#5a5f6d] dark:text-[#a1a7b5]">
              Configure your local ZOONIE installation, privacy controls, and offline storage.
            </p>
          </div>
          {toast && (
            <span className="rounded-xl bg-emerald-500/12 px-3.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              {toast}
            </span>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/8 px-4 py-2.5 text-xs text-red-600 dark:text-red-400">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[230px_1fr] gap-6">
          {/* Category Nav */}
          <nav className="space-y-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-medium transition cursor-pointer ${
                  tab === t.id
                    ? "bg-[#5b5ce6] text-white"
                    : "text-[#5a5f6d] dark:text-[#a1a7b5] hover:bg-white dark:hover:bg-[#1b1d23]"
                }`}
              >
                <t.icon className="h-4 w-4" />
                <span>{t.label}</span>
              </button>
            ))}
          </nav>

          {/* Active Category Panel */}
          <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-6 space-y-5">
            {tab === "general" && (
              <div className="space-y-5">
                <h2 className="text-base font-semibold">General &amp; Local Account</h2>
                <form onSubmit={handleSaveProfile} className="space-y-3 max-w-md">
                  <div>
                    <label className="block text-xs font-medium mb-1">Full Name</label>
                    <input
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      disabled={user?.is_guest}
                      className="h-10 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3 text-sm outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Optional Email (unverified offline)
                    </label>
                    <input
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={user?.is_guest}
                      className="h-10 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3 text-sm outline-none"
                    />
                  </div>
                  {!user?.is_guest && (
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#111217] dark:bg-white px-4 py-2 text-xs font-medium text-white dark:text-[#111217] cursor-pointer"
                    >
                      <Save className="h-3.5 w-3.5" /> Update Profile
                    </button>
                  )}
                </form>

                <div className="border-t border-[#e5e7eb] dark:border-white/10 pt-4 max-w-md space-y-3 text-xs">
                  <label className="block font-medium">Application Language</label>
                  <select
                    value={String(settings?.general?.language || "en")}
                    onChange={(e) => void saveCategory("general", { language: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3"
                  >
                    <option value="en">English</option>
                    <option value="es">Español</option>
                    <option value="fr">Français</option>
                    <option value="de">Deutsch</option>
                    <option value="hi">हिन्दी</option>
                  </select>
                </div>
              </div>
            )}

            {tab === "appearance" && (
              <div className="space-y-5">
                <h2 className="text-base font-semibold">Appearance</h2>
                <div className="flex gap-3">
                  {(["light", "dark"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setTheme(t);
                        void saveCategory("appearance", { theme: t });
                      }}
                      className={`rounded-xl border px-5 py-3 text-xs font-semibold capitalize cursor-pointer ${
                        theme === t
                          ? "border-[#5b5ce6] bg-[#5b5ce6]/10 text-[#5b5ce6]"
                          : "border-[#e5e7eb] dark:border-white/15"
                      }`}
                    >
                      {t} Mode
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tab === "ai_config" && settings && (
              <div className="space-y-4 max-w-lg text-xs">
                <h2 className="text-base font-semibold">AI Inference Configuration</h2>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium mb-1">Default Temperature</label>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={2}
                      defaultValue={Number(settings.ai_config?.temperature ?? 0.7)}
                      onBlur={(e) =>
                        void saveCategory("ai_config", { temperature: Number(e.target.value) })
                      }
                      className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Max Tokens</label>
                    <input
                      type="number"
                      defaultValue={Number(settings.ai_config?.max_tokens ?? 2048)}
                      onBlur={(e) =>
                        void saveCategory("ai_config", { max_tokens: Number(e.target.value) })
                      }
                      className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3"
                    />
                  </div>
                </div>
              </div>
            )}

            {tab === "memory" && settings && (
              <div className="space-y-4 text-xs">
                <h2 className="text-base font-semibold">Memory Controls</h2>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.memory?.enabled ?? true)}
                    onChange={(e) =>
                      void saveCategory("memory", { enabled: e.target.checked })
                    }
                    className="h-4 w-4 accent-[#5b5ce6]"
                  />
                  <span>Inject enabled memories into chat context automatically</span>
                </label>
                <p className="text-[#5a5f6d] dark:text-[#a1a7b5]">
                  ZOONIE respects your privacy and never silently turns conversations into permanent memory unless you add them in Memory Centre.
                </p>
              </div>
            )}

            {tab === "voice" && settings && (
              <div className="space-y-4 text-xs max-w-md">
                <h2 className="text-base font-semibold">Offline Voice Preferences</h2>
                <div>
                  <label className="block font-medium mb-1">Whisper STT Model Size</label>
                  <select
                    value={String(settings.voice?.stt_model || "base")}
                    onChange={(e) => void saveCategory("voice", { stt_model: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3"
                  >
                    <option value="tiny">tiny (fastest CPU)</option>
                    <option value="base">base (balanced)</option>
                    <option value="small">small (higher accuracy)</option>
                  </select>
                </div>
              </div>
            )}

            {tab === "storage" && settings && (
              <div className="space-y-5 text-xs">
                <h2 className="text-base font-semibold">Local Storage &amp; Encrypted Backup</h2>
                <div className="space-y-2 rounded-xl bg-[#fafafb] dark:bg-[#141519] p-4 font-mono text-[11px]">
                  <p>Database: {String(settings.storage?.database_path || "")}</p>
                  <p>Documents: {String(settings.storage?.documents_path || "")}</p>
                  <p>Models: {String(settings.storage?.models_path || "")}</p>
                  <p>Backups: {String(settings.storage?.backups_path || "")}</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-[#e5e7eb] dark:border-white/10 p-4 space-y-2.5">
                    <p className="font-semibold">Create Encrypted Backup (.zbk)</p>
                    <input
                      type="password"
                      value={backupPass}
                      onChange={(e) => setBackupPass(e.target.value)}
                      placeholder="Encryption passphrase (min 6 chars)"
                      className="h-9 w-full rounded-lg border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3"
                    />
                    <button
                      type="button"
                      onClick={() => void handleDownloadBackup()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#5b5ce6] px-3.5 py-2 text-white font-medium cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" /> Encrypt &amp; Download Backup
                    </button>
                  </div>

                  <div className="rounded-xl border border-[#e5e7eb] dark:border-white/10 p-4 space-y-2.5">
                    <p className="font-semibold">Restore Encrypted Backup</p>
                    <input
                      type="password"
                      value={restorePass}
                      onChange={(e) => setRestorePass(e.target.value)}
                      placeholder="Backup passphrase"
                      className="h-9 w-full rounded-lg border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3"
                    />
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e7eb] dark:border-white/15 px-3.5 py-2 font-medium cursor-pointer hover:bg-[#f3f4f6] dark:hover:bg-white/5">
                      <Upload className="h-3.5 w-3.5" /> Select .zbk Backup File
                      <input
                        type="file"
                        accept=".zbk"
                        className="hidden"
                        onChange={(e) => void handleRestoreBackup(e.target.files?.[0])}
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {tab === "privacy" && (
              <div className="space-y-5 text-xs">
                <h2 className="text-base font-semibold">Privacy, Sessions &amp; Recovery Key</h2>

                <div>
                  <p className="font-semibold mb-2">Active Local Sessions ({sessions.length})</p>
                  <div className="space-y-2">
                    {sessions.map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between rounded-xl bg-[#fafafb] dark:bg-[#141519] px-3.5 py-2.5"
                      >
                        <div>
                          <p className="font-medium">
                            {s.device_label} {s.is_current && <span className="text-[#5b5ce6]">(Current)</span>}
                          </p>
                          <p className="text-[11px] text-[#8b91a0]">
                            Last active: {new Date(s.last_active_at).toLocaleString()}
                          </p>
                        </div>
                        {!s.is_current && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/auth/sessions/${s.id}`, { method: "DELETE" });
                              await loadSettings();
                            }}
                            className="rounded-lg p-1.5 text-red-500 hover:bg-red-500/10 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {!user?.is_guest && (
                  <div className="rounded-xl border border-[#e5e7eb] dark:border-white/10 p-4 space-y-2.5 max-w-md">
                    <p className="font-semibold flex items-center gap-1.5">
                      <KeyRound className="h-3.5 w-3.5 text-[#5b5ce6]" /> Rotate Offline Recovery Key
                    </p>
                    <p className="text-[#5a5f6d] dark:text-[#a1a7b5]">
                      Current hint: <span className="font-mono">{user?.recovery_key_hint || "None"}</span>
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="password"
                        value={regenPass}
                        onChange={(e) => setRegenPass(e.target.value)}
                        placeholder="Confirm current password"
                        className="h-9 flex-1 rounded-lg border border-[#e5e7eb] dark:border-white/15 bg-[#fafafb] dark:bg-[#141519] px-3"
                      />
                      <button
                        type="button"
                        onClick={() => void handleRegenKey()}
                        className="rounded-lg bg-[#111217] dark:bg-white px-3 text-white dark:text-[#111217] font-medium cursor-pointer"
                      >
                        Rotate
                      </button>
                    </div>
                    {newRecoveryKey && (
                      <p className="font-mono font-bold text-[#5b5ce6] select-all pt-1">
                        New Key: {newRecoveryKey}
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleExportJson()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#e5e7eb] dark:border-white/15 px-4 py-2 font-medium hover:bg-[#f3f4f6] dark:hover:bg-white/5 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" /> Export My Data (JSON)
                </button>
              </div>
            )}

            {tab === "network" && settings && (
              <div className="space-y-4 text-xs">
                <h2 className="text-base font-semibold">Offline-First Network Controls</h2>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.network?.offline_mode ?? true)}
                    onChange={(e) =>
                      void saveCategory("network", { offline_mode: e.target.checked })
                    }
                    className="h-4 w-4 accent-[#5b5ce6]"
                  />
                  <span className="font-medium">Enable Offline Mode (keep all inference &amp; auth strictly local)</span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.network?.allow_model_downloads ?? true)}
                    onChange={(e) =>
                      void saveCategory("network", { allow_model_downloads: e.target.checked })
                    }
                    className="h-4 w-4 accent-[#5b5ce6]"
                  />
                  <span>Allow one-time Ollama model downloads when online</span>
                </label>
              </div>
            )}

            {tab === "advanced" && (
              <div className="space-y-4 text-xs">
                <h2 className="text-base font-semibold">Runtime Diagnostics &amp; Backend Logs</h2>
                <div className="max-h-72 overflow-auto rounded-xl bg-[#14161c] p-3.5 font-mono text-[11px] text-gray-200 space-y-1.5">
                  {logs.length === 0 ? (
                    <p className="text-gray-400">No runtime log entries yet.</p>
                  ) : (
                    logs.map((l, i) => (
                      <div key={i}>
                        <span className="text-gray-500">[{l.timestamp.slice(11, 19)}]</span>{" "}
                        <span className="text-indigo-400">[{l.component}]</span> {l.message}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
