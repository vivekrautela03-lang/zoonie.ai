"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  HardDrive,
  RefreshCw,
  Server,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { DashboardData } from "@/lib/types";

export function SystemDashboardWorkspace() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<DashboardData>("/api/system/dashboard");
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 8000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <div className="h-full overflow-y-auto bg-[#fafafb] dark:bg-[#141519] p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">System Infrastructure Dashboard</h1>
            <p className="text-sm text-[#5a5f6d] dark:text-[#a1a7b5]">
              Live local hardware telemetry, Ollama runtime status, SQLite health, and ChromaDB vector store diagnostics.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e5e7eb] dark:border-white/15 bg-white dark:bg-[#1b1d23] px-3.5 py-2 text-xs font-medium cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh Now
          </button>
        </div>

        {data && (
          <>
            {/* Hardware Metrics Grid (Real psutil / nvidia-smi) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-4">
                <div className="flex items-center justify-between text-xs text-[#5a5f6d] dark:text-[#a1a7b5]">
                  <span>CPU Usage</span>
                  <Cpu className="h-4 w-4 text-[#5b5ce6]" />
                </div>
                <p className="mt-2 text-2xl font-bold">{data.hardware.cpu_percent}%</p>
                <p className="mt-1 text-[11px] text-[#8b91a0]">
                  {data.hardware.cpu_cores} logical cores
                </p>
                <div className="mt-2.5 h-1.5 rounded-full bg-[#e5e7eb] dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#5b5ce6]"
                    style={{ width: `${Math.min(100, data.hardware.cpu_percent)}%` }}
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-4">
                <div className="flex items-center justify-between text-xs text-[#5a5f6d] dark:text-[#a1a7b5]">
                  <span>RAM Usage</span>
                  <Activity className="h-4 w-4 text-[#5b5ce6]" />
                </div>
                <p className="mt-2 text-2xl font-bold">{data.hardware.ram_percent}%</p>
                <p className="mt-1 text-[11px] text-[#8b91a0]">
                  {data.hardware.ram_used_gb} / {data.hardware.ram_total_gb} GB
                </p>
                <div className="mt-2.5 h-1.5 rounded-full bg-[#e5e7eb] dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#5b5ce6]"
                    style={{ width: `${Math.min(100, data.hardware.ram_percent)}%` }}
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-4">
                <div className="flex items-center justify-between text-xs text-[#5a5f6d] dark:text-[#a1a7b5]">
                  <span>Local Storage</span>
                  <HardDrive className="h-4 w-4 text-[#5b5ce6]" />
                </div>
                <p className="mt-2 text-2xl font-bold">{data.hardware.disk_free_gb} GB free</p>
                <p className="mt-1 text-[11px] text-[#8b91a0]">
                  {data.hardware.disk_used_gb} / {data.hardware.disk_total_gb} GB ({data.hardware.disk_percent}%)
                </p>
                <div className="mt-2.5 h-1.5 rounded-full bg-[#e5e7eb] dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#5b5ce6]"
                    style={{ width: `${Math.min(100, data.hardware.disk_percent)}%` }}
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-4">
                <div className="flex items-center justify-between text-xs text-[#5a5f6d] dark:text-[#a1a7b5]">
                  <span>GPU Telemetry</span>
                  <Zap className="h-4 w-4 text-[#5b5ce6]" />
                </div>
                {data.hardware.gpu.available ? (
                  <>
                    <p className="mt-2 text-2xl font-bold">
                      {data.hardware.gpu.utilization_percent}%
                    </p>
                    <p className="mt-1 text-[11px] text-[#8b91a0] truncate">
                      {data.hardware.gpu.name} ({data.hardware.gpu.memory_used_mb}/
                      {data.hardware.gpu.memory_total_mb} MB)
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-2 text-base font-semibold text-[#5a5f6d] dark:text-[#a1a7b5]">
                      Not detected
                    </p>
                    <p className="mt-1 text-[11px] text-[#8b91a0]">
                      Running via CPU or non-NVIDIA accelerator
                    </p>
                  </>
                )}
              </div>
            </div>

            {/* AI & Services Status */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 space-y-3">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Server className="h-4 w-4 text-[#5b5ce6]" /> Local AI Runtime &amp; Mode
                </h2>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between py-1 border-b border-[#e5e7eb]/60 dark:border-white/8">
                    <span className="text-[#5a5f6d] dark:text-[#a1a7b5]">Ollama Runtime</span>
                    <span className="font-semibold">
                      {data.ai.ollama.running
                        ? `Running (v${data.ai.ollama.version})`
                        : "Offline"}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-[#e5e7eb]/60 dark:border-white/8">
                    <span className="text-[#5a5f6d] dark:text-[#a1a7b5]">Active Default Model</span>
                    <span className="font-mono font-semibold">
                      {data.ai.active_model || "None selected"}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-[#e5e7eb]/60 dark:border-white/8">
                    <span className="text-[#5a5f6d] dark:text-[#a1a7b5]">Loaded in Memory</span>
                    <span className="font-mono">
                      {data.ai.loaded_models.length
                        ? data.ai.loaded_models.join(", ")
                        : "Idle (loads on prompt)"}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-[#e5e7eb]/60 dark:border-white/8">
                    <span className="text-[#5a5f6d] dark:text-[#a1a7b5]">Last Inference Speed</span>
                    <span className="font-mono">
                      {data.ai.last_tokens_per_second
                        ? `${data.ai.last_tokens_per_second} tok/s`
                        : "No recent run"}
                    </span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-[#5a5f6d] dark:text-[#a1a7b5]">Network Mode</span>
                    <span className="inline-flex items-center gap-1 font-semibold">
                      {data.services.network.offline_mode ? (
                        <>
                          <WifiOff className="h-3.5 w-3.5 text-[#5b5ce6]" /> Offline-First Mode
                        </>
                      ) : (
                        <>
                          <Wifi className="h-3.5 w-3.5 text-emerald-500" /> Online Downloads Allowed
                        </>
                      )}
                    </span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#1b1d23] p-5 space-y-3">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Database className="h-4 w-4 text-[#5b5ce6]" /> Database &amp; Vector Health
                </h2>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between py-1 border-b border-[#e5e7eb]/60 dark:border-white/8">
                    <span className="text-[#5a5f6d] dark:text-[#a1a7b5]">SQLite Database</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Healthy (
                      {(data.services.database.size_bytes / 1024).toFixed(1)} KB)
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-[#e5e7eb]/60 dark:border-white/8">
                    <span className="text-[#5a5f6d] dark:text-[#a1a7b5]">ChromaDB Vector Store</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />{" "}
                      {data.services.vector_db.healthy
                        ? `Healthy (${data.services.vector_db.collections ?? 0} collections)`
                        : "Degraded"}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-[#e5e7eb]/60 dark:border-white/8">
                    <span className="text-[#5a5f6d] dark:text-[#a1a7b5]">Backend Binding</span>
                    <span className="font-mono">127.0.0.1:8765 (Localhost only)</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-[#5a5f6d] dark:text-[#a1a7b5]">Your Isolated Records</span>
                    <span>
                      {data.services.database.user_conversations} chats •{" "}
                      {data.services.database.user_projects} projects •{" "}
                      {data.services.database.user_files} files •{" "}
                      {data.services.database.user_memories} memories
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
