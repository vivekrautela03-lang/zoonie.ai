"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  AudioLines,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  FolderOpen,
  Globe,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Play,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { API_BASE, apiFetch, getStoredToken, isLocalBackend, streamSSE } from "@/lib/api";
import { MOBILE_OFFLINE_MODELS, getPreferredMobileModelId, isDeviceModelId, streamMobileChat } from "@/lib/mobileLocalAI";
import { tryDirectBrowserOnlineLLM } from "@/lib/agentRouter";
import type { InstalledModel, VoiceStatus } from "@/lib/types";

interface VoiceActionResult {
  tool: string;
  status: "done" | "needs_confirm" | "failed" | "info";
  summary: string;
  data?: Record<string, unknown>;
  confirm_payload?: { tool: string; args: Record<string, unknown> } | null;
  confirmed_done?: boolean;
}

interface VoiceMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  spokenText?: string;
  actions?: VoiceActionResult[];
  timestamp: string;
}

interface VoiceReminder {
  id: string;
  message: string;
  due_label: string;
  status: "scheduled" | "fired";
}

type OrbState = "idle" | "listening" | "thinking" | "executing" | "speaking";

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const QUICK_TASKS: Array<{ label: string; prompt: string; icon: React.ComponentType<{ className?: string }> }> = [
  { label: "System Status", prompt: "Check my CPU, RAM, GPU and battery status", icon: Cpu },
  { label: "Take Screenshot", prompt: "Take a screenshot", icon: Camera },
  { label: "Current Time", prompt: "What time is it?", icon: Clock },
  { label: "Open Notepad", prompt: "Open Notepad", icon: Terminal },
  { label: "Open Windows", prompt: "List open windows", icon: FolderOpen },
  { label: "1 Min Timer", prompt: "Set a timer for 1 minute to stretch", icon: Bell },
  { label: "Play YouTube", prompt: "Play lofi study beats on YouTube", icon: Play },
  { label: "Weather", prompt: "Weather in Mumbai", icon: Globe },
];

export function VoiceAssistantWorkspace({
  installedModels,
  activeModel,
}: {
  installedModels: InstalledModel[];
  activeModel: string;
}) {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [selectedVoice, setSelectedVoice] = useState("");
  const [speechRate, setSpeechRate] = useState(1);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [handsFree, setHandsFree] = useState(false);
  const [focusMode, setFocusMode] = useState(false);

  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [statusLabel, setStatusLabel] = useState("Tap the orb or speak a task");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [textInput, setTextInput] = useState("");
  const [micLevel, setMicLevel] = useState(0);
  const [error, setError] = useState("");

  const [history, setHistory] = useState<VoiceMessage[]>([]);
  const [reminders, setReminders] = useState<VoiceReminder[]>([]);
  const [confirmingKey, setConfirmingKey] = useState<string | null>(null);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const handsFreeRef = useRef(handsFree);
  const announcedRemindersRef = useRef<Set<string>>(new Set());
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    handsFreeRef.current = handsFree;
  }, [handsFree]);

  useEffect(() => {
    apiFetch<VoiceStatus>("/api/voice/status")
      .then((res) => {
        setStatus(res);
        if (res.tts.voices.length > 0) setSelectedVoice(res.tts.voices[0]);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (history.length > 0) {
      feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [history]);

  const stopMeter = useCallback(() => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setOrbState((prev) => (prev === "speaking" ? "idle" : prev));
  }, []);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    stopMeter();
  }, [stopMeter]);

  useEffect(() => {
    return () => {
      stopListening();
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking]);

  const speakLocally = useCallback(
    async (text: string, onDone?: () => void) => {
      const clean = text.trim();
      if (!clean) {
        onDone?.();
        return;
      }
      stopSpeaking();
      setOrbState("speaking");
      setStatusLabel("Speaking...");

      // 1. Try local offline WAV synthesis (Piper or Windows SAPI5 System.Speech)
      if (status?.tts.available) {
        try {
          const token = getStoredToken();
          const res = await fetch(`${API_BASE}/api/voice/synthesize`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            credentials: "include",
            body: JSON.stringify({
              text: clean,
              voice: selectedVoice || undefined,
              rate: speechRate,
            }),
          });
          if (res.ok) {
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const audio = new Audio(url);
            audioRef.current = audio;
            audio.onended = () => {
              URL.revokeObjectURL(url);
              audioRef.current = null;
              setOrbState("idle");
              setStatusLabel("Tap the orb or speak a task");
              onDone?.();
            };
            audio.onerror = () => {
              URL.revokeObjectURL(url);
              audioRef.current = null;
              setOrbState("idle");
              onDone?.();
            };
            await audio.play();
            return;
          }
        } catch {
          // Fall through to browser speechSynthesis
        }
      }

      // 2. Fallback: instant browser SpeechSynthesis
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        const utter = new SpeechSynthesisUtterance(clean);
        utter.rate = Math.max(0.7, Math.min(1.6, 1 + speechRate * 0.08));
        utter.onend = () => {
          setOrbState("idle");
          setStatusLabel("Tap the orb or speak a task");
          onDone?.();
        };
        utter.onerror = () => {
          setOrbState("idle");
          onDone?.();
        };
        window.speechSynthesis.speak(utter);
      } else {
        setOrbState("idle");
        onDone?.();
      }
    },
    [selectedVoice, speechRate, status?.tts.available, stopSpeaking]
  );

  const loadReminders = useCallback(async () => {
    try {
      const res = await apiFetch<{ reminders: VoiceReminder[] }>("/api/voice/reminders");
      setReminders(res.reminders || []);
      for (const r of res.reminders || []) {
        if (r.status === "fired" && !announcedRemindersRef.current.has(r.id)) {
          announcedRemindersRef.current.add(r.id);
          if (autoSpeak) {
            void speakLocally(`Reminder alert: ${r.message}`);
          }
        }
      }
    } catch {
      // ignore background poll failures
    }
  }, [autoSpeak, speakLocally]);

  useEffect(() => {
    void loadReminders();
    const id = setInterval(() => void loadReminders(), 8000);
    return () => clearInterval(id);
  }, [loadReminders]);

  const startVoiceListenRef = useRef<() => Promise<void>>(async () => {});

  const runVoiceAgent = useCallback(
    async (utterance: string) => {
      const cleanUtterance = utterance.trim();
      if (!cleanUtterance) return;

      setError("");
      setInterimTranscript("");
      stopSpeaking();

      const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const userMsg: VoiceMessage = {
        id: `u_${Date.now()}`,
        role: "user",
        text: cleanUtterance,
        timestamp: nowStr,
      };
      const assistantId = `a_${Date.now() + 1}`;

      setHistory((prev) => [
        ...prev,
        userMsg,
        { id: assistantId, role: "assistant", text: "", actions: [], timestamp: nowStr },
      ]);
      setOrbState("thinking");
      setStatusLabel("Understanding your request...");

      const model =
        activeModel && activeModel !== "zoonie:auto"
          ? activeModel
          : installedModels.find((m) => !m.is_embedding_model)?.name || undefined;

      const recentHistory = history.slice(-6).map((h) => ({ role: h.role, content: h.text }));
      let fullReply = "";
      let spokenText = "";
      const collectedActions: VoiceActionResult[] = [];

      const useOnDeviceVoice =
        isDeviceModelId(activeModel) ||
        (!isLocalBackend() && typeof navigator !== "undefined" && !navigator.onLine);

      if (useOnDeviceVoice) {
        const chosenDev = isDeviceModelId(activeModel)
          ? activeModel
          : getPreferredMobileModelId() || MOBILE_OFFLINE_MODELS[0].id;
        try {
          const res = await streamMobileChat(
            [
              { role: "system", content: "You are ZOONIE Voice running offline on the user's phone. Reply in 1-2 short natural spoken sentences." },
              ...recentHistory.map((h) => ({ role: h.role as "user" | "assistant", content: h.content })),
              { role: "user", content: cleanUtterance },
            ],
            {
              modelId: chosenDev,
              temperature: 0.65,
              maxTokens: 160,
              onLoadProgress: (info) => setStatusLabel(`${info.text} (${info.percent}%)`),
              onToken: (delta) => {
                fullReply += delta;
                setHistory((prev) => prev.map((m) => (m.id === assistantId ? { ...m, text: fullReply } : m)));
              },
            }
          );
          const cleanOut = (fullReply || res.content).replace(/[*#`_]/g, "").trim();
          setHistory((prev) => prev.map((m) => (m.id === assistantId ? { ...m, text: cleanOut, spokenText: cleanOut } : m)));
          if (autoSpeak && cleanOut) {
            await speakLocally(cleanOut, () => {
              if (handsFreeRef.current) setTimeout(() => void startVoiceListenRef.current(), 350);
            });
          } else {
            setOrbState("idle");
            setStatusLabel("Tap the orb or speak a task");
          }
          return;
        } catch (err) {
          setOrbState("idle");
          setError(err instanceof Error ? err.message : "Offline voice model failed.");
          return;
        }
      }

      // On live web/mobile (not desktop localhost): use direct browser online LLM for instant spoken answers, with seamless fallback to fast 95MB offline on-device AI!
      if (!isLocalBackend() && !useOnDeviceVoice && !/\b(time|date|weather)\b/i.test(cleanUtterance)) {
        const directVoice = await tryDirectBrowserOnlineLLM(
          [
            { role: "system", content: "You are ZOONIE Voice Assistant. Reply in 1 to 2 natural, concise spoken sentences without markdown." },
            ...recentHistory.map((h) => ({ role: h.role as "user" | "assistant", content: h.content })),
            { role: "user", content: cleanUtterance },
          ],
          {
            temperature: 0.6,
            maxTokens: 160,
            onToken: (delta) => {
              fullReply += delta;
              setHistory((prev) => prev.map((m) => (m.id === assistantId ? { ...m, text: fullReply } : m)));
            },
          }
        );
        if (directVoice && directVoice.content) {
          const cleanOut = directVoice.content.replace(/[*#`_]/g, "").trim();
          setHistory((prev) => prev.map((m) => (m.id === assistantId ? { ...m, text: cleanOut, spokenText: cleanOut } : m)));
          if (autoSpeak && cleanOut) {
            await speakLocally(cleanOut, () => {
              if (handsFreeRef.current) setTimeout(() => void startVoiceListenRef.current(), 350);
            });
          } else {
            setOrbState("idle");
            setStatusLabel("Tap the orb or speak a task");
          }
          return;
        }
      }

      try {
        await streamSSE(
          "/api/voice/agent/stream",
          {
            utterance: cleanUtterance,
            history: recentHistory,
            model,
          },
          (evt) => {
            const kind = String(evt.type || "");
            if (kind === "status") {
              const stage = String(evt.stage || "thinking");
              if (stage === "executing") setOrbState("executing");
              else if (stage === "speaking") setOrbState("speaking");
              else setOrbState("thinking");
              if (typeof evt.text === "string") setStatusLabel(evt.text);
            } else if (kind === "action_start") {
              setOrbState("executing");
              setStatusLabel(`Running ${String(evt.tool || "task").replaceAll("_", " ")}...`);
            } else if (kind === "action_done" && evt.action) {
              collectedActions.push(evt.action as VoiceActionResult);
              setHistory((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, actions: [...collectedActions] } : m))
              );
              if ((evt.action as VoiceActionResult).tool === "reminder_timer") {
                void loadReminders();
              }
            } else if (kind === "delta" && typeof evt.delta === "string") {
              fullReply += evt.delta;
              setHistory((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, text: fullReply } : m))
              );
            } else if (kind === "done") {
              if (typeof evt.reply === "string" && evt.reply) fullReply = evt.reply;
              spokenText = typeof evt.spoken_text === "string" ? evt.spoken_text : fullReply;
              if (Array.isArray(evt.actions)) {
                setHistory((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? {
                          ...m,
                          text: fullReply,
                          spokenText,
                          actions: evt.actions as VoiceActionResult[],
                        }
                      : m
                  )
                );
              }
            } else if (kind === "error") {
              setError(String(evt.error || "Voice agent error."));
            }
          }
        );

        const toSpeak = (spokenText || fullReply).trim();
        if (autoSpeak && toSpeak) {
          await speakLocally(toSpeak, () => {
            if (handsFreeRef.current) {
              setTimeout(() => void startVoiceListenRef.current(), 350);
            }
          });
        } else {
          setOrbState("idle");
          setStatusLabel("Tap the orb or speak a task");
          if (handsFreeRef.current) {
            setTimeout(() => void startVoiceListenRef.current(), 500);
          }
        }
      } catch (err) {
        setOrbState("idle");
        setStatusLabel("Tap the orb or speak a task");
        setError(err instanceof Error ? err.message : "Voice agent request failed.");
      }
    },
    [activeModel, autoSpeak, history, installedModels, loadReminders, speakLocally, stopSpeaking]
  );

  const handleConfirmAction = async (msgId: string, actionIdx: number, payload: { tool: string; args: Record<string, unknown> }) => {
    const key = `${msgId}_${actionIdx}`;
    setConfirmingKey(key);
    setOrbState("executing");
    setStatusLabel(`Executing ${payload.tool.replaceAll("_", " ")}...`);
    try {
      const res = await apiFetch<{ action: VoiceActionResult; spoken_text: string }>("/api/voice/agent/confirm", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setHistory((prev) =>
        prev.map((m) => {
          if (m.id !== msgId || !m.actions) return m;
          const next = [...m.actions];
          next[actionIdx] = { ...res.action, confirmed_done: true };
          return { ...m, actions: next };
        })
      );
      if (autoSpeak && res.spoken_text) {
        await speakLocally(res.spoken_text);
      } else {
        setOrbState("idle");
        setStatusLabel("Tap the orb or speak a task");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action execution failed.");
      setOrbState("idle");
    } finally {
      setConfirmingKey(null);
    }
  };

  const startMicVisualizer = async (stream: MediaStream) => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      const src = ctx.createMediaStreamSource(stream);
      src.connect(analyser);
      audioCtxRef.current = ctx;
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length / 255;
        setMicLevel(Math.min(1, avg * 2.6));
        animFrameRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Visualizer optional
    }
  };

  const startVoiceListen = useCallback(async () => {
    setError("");
    // Barge-in: tapping orb while speaking interrupts speech and listens immediately
    if (orbState === "speaking") {
      stopSpeaking();
    }
    if (orbState === "listening") {
      stopListening();
      setOrbState("idle");
      setStatusLabel("Tap the orb or speak a task");
      return;
    }

    // 1. Prefer Browser Live SpeechRecognition for instant ChatGPT-Voice feel
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (SpeechRecCtor && !status?.stt.whisper_installed) {
      try {
        // Optional audio level meter
        let meterStream: MediaStream | null = null;
        try {
          meterStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          void startMicVisualizer(meterStream);
        } catch {
          // Proceed with SpeechRecognition even if AudioContext meter unavailable
        }

        const rec = new SpeechRecCtor();
        rec.lang = "en-US";
        rec.continuous = false;
        rec.interimResults = true;

        let finalTranscript = "";
        rec.onresult = (ev) => {
          let interim = "";
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const piece = ev.results[i][0].transcript;
            if (ev.results[i].isFinal) finalTranscript += piece + " ";
            else interim += piece;
          }
          setInterimTranscript((finalTranscript + interim).trim());
        };
        rec.onerror = (ev) => {
          meterStream?.getTracks().forEach((t) => t.stop());
          stopMeter();
          if (ev.error !== "no-speech" && ev.error !== "aborted") {
            setError(`Microphone recognition error: ${ev.error}. You can also type a voice command below.`);
          }
          setOrbState("idle");
          setStatusLabel("Tap the orb or speak a task");
        };
        rec.onend = () => {
          meterStream?.getTracks().forEach((t) => t.stop());
          stopMeter();
          recognitionRef.current = null;
          const heard = finalTranscript.trim();
          if (heard) {
            void runVoiceAgent(heard);
          } else {
            setOrbState("idle");
            setStatusLabel("Tap the orb or speak a task");
          }
        };

        recognitionRef.current = rec;
        setOrbState("listening");
        setStatusLabel("Listening... speak naturally");
        setInterimTranscript("");
        rec.start();
        return;
      } catch {
        setError("Microphone access was blocked. Allow mic access or type a command below.");
        setOrbState("idle");
        return;
      }
    }

    // 2. Local offline faster-whisper push-to-talk recording
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      void startMicVisualizer(stream);
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        stopMeter();
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        const fd = new FormData();
        fd.append("audio", blob, "voice.webm");
        setOrbState("thinking");
        setStatusLabel("Transcribing locally with Whisper...");
        try {
          const res = await apiFetch<{ text: string }>("/api/voice/transcribe", {
            method: "POST",
            body: fd,
          });
          if (res.text.trim()) {
            await runVoiceAgent(res.text.trim());
          } else {
            setOrbState("idle");
            setStatusLabel("No speech detected. Tap to try again.");
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : "Local transcription failed.");
          setOrbState("idle");
        }
      };
      recorderRef.current = rec;
      rec.start();
      setOrbState("listening");
      setStatusLabel("Recording offline... Tap orb when done");
    } catch {
      setError("Microphone permission denied. You can still type voice commands below.");
      setOrbState("idle");
    }
  }, [orbState, runVoiceAgent, status?.stt.whisper_installed, stopListening, stopMeter, stopSpeaking]);

  useEffect(() => {
    startVoiceListenRef.current = startVoiceListen;
  }, [startVoiceListen]);

  const handleDismissReminder = async (id: string) => {
    await apiFetch(`/api/voice/reminders/${id}`, { method: "DELETE" });
    setReminders((prev) => prev.filter((r) => r.id !== id));
  };

  // Dynamic ChatGPT-style Orb visual scale & glow
  const orbScale =
    orbState === "listening"
      ? 1 + micLevel * 0.22
      : orbState === "speaking"
        ? 1.07
        : orbState === "executing"
          ? 1.04
          : 1;

  const orbGradient =
    orbState === "listening"
      ? "from-sky-400 via-blue-500 to-indigo-600 shadow-[0_0_65px_rgba(56,189,248,0.55)]"
      : orbState === "executing"
        ? "from-emerald-400 via-teal-500 to-indigo-600 shadow-[0_0_65px_rgba(16,185,129,0.50)]"
        : orbState === "speaking"
          ? "from-indigo-400 via-[#5b5ce6] to-sky-400 shadow-[0_0_70px_rgba(91,92,230,0.58)]"
          : orbState === "thinking"
            ? "from-violet-400 via-indigo-500 to-blue-500 shadow-[0_0_55px_rgba(139,92,246,0.48)]"
            : "from-sky-300 via-indigo-400 to-[#5b5ce6] shadow-[0_0_45px_rgba(91,92,230,0.32)]";

  return (
    <div
      className={
        focusMode
          ? "fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#0b0d14] text-white p-6"
          : "h-full flex flex-col bg-[#f8f9fc] dark:bg-[#0f1015] overflow-hidden"
      }
    >
      {/* Top Control Header */}
      <div
        className={
          focusMode
            ? "w-full max-w-3xl flex items-center justify-between"
            : "flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#161820] px-5 py-3"
        }
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-[#5b5ce6] text-white shadow-sm">
            <AudioLines className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold tracking-tight">ZOONIE Voice Agent</h1>
              <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                PC Tasks Ready
              </span>
            </div>
            <p className={`text-[11px] ${focusMode ? "text-white/60" : "text-[#5a5f6d] dark:text-[#9ca3af]"}`}>
              Natural live voice + offline Windows SAPI5/Piper TTS + real PC automation
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Voice selector */}
          {status?.tts.voices && status.tts.voices.length > 0 && (
            <select
              aria-label="Voice selection"
              value={selectedVoice}
              onChange={(e) => setSelectedVoice(e.target.value)}
              className={`h-8 rounded-lg border px-2.5 text-xs outline-none ${
                focusMode
                  ? "border-white/15 bg-white/10 text-white"
                  : "border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015]"
              }`}
            >
              {status.tts.voices.map((v) => (
                <option key={v} value={v} className="text-black">
                  {v.replace("Microsoft ", "").replace(" Desktop", "")}
                </option>
              ))}
            </select>
          )}

          {/* Speed */}
          <select
            aria-label="Speech speed"
            value={speechRate}
            onChange={(e) => setSpeechRate(Number(e.target.value))}
            className={`h-8 rounded-lg border px-2 text-xs outline-none ${
              focusMode
                ? "border-white/15 bg-white/10 text-white"
                : "border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015]"
            }`}
          >
            <option value={-1} className="text-black">0.9x</option>
            <option value={0} className="text-black">1.0x</option>
            <option value={1} className="text-black">1.1x</option>
            <option value={2} className="text-black">1.25x</option>
          </select>

          {/* Hands-Free Loop Toggle */}
          <button
            type="button"
            onClick={() => setHandsFree((h) => !h)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
              handsFree
                ? "border-sky-500/40 bg-sky-500/15 text-sky-600 dark:text-sky-300"
                : focusMode
                  ? "border-white/15 bg-white/5 text-white/75"
                  : "border-[#e5e7eb] dark:border-white/12 text-[#5a5f6d] dark:text-[#a1a7b5]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Hands-Free {handsFree ? "ON" : "OFF"}</span>
          </button>

          {/* Auto-speak Toggle */}
          <button
            type="button"
            onClick={() => {
              if (autoSpeak) stopSpeaking();
              setAutoSpeak((s) => !s);
            }}
            title={autoSpeak ? "Mute spoken replies" : "Unmute spoken replies"}
            className={`rounded-lg border p-1.5 transition cursor-pointer ${
              focusMode
                ? "border-white/15 bg-white/5 text-white"
                : "border-[#e5e7eb] dark:border-white/12 text-[#5a5f6d] dark:text-[#a1a7b5]"
            }`}
          >
            {autoSpeak ? <Volume2 className="h-4 w-4 text-[#5b5ce6]" /> : <VolumeX className="h-4 w-4" />}
          </button>

          {/* Full-screen ChatGPT Focus Mode Toggle */}
          <button
            type="button"
            onClick={() => setFocusMode((f) => !f)}
            title={focusMode ? "Exit full-screen orb" : "ChatGPT full-screen voice mode"}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
              focusMode
                ? "border-white/20 bg-white/10 text-white hover:bg-white/20"
                : "border-[#e5e7eb] dark:border-white/12 text-[#111217] dark:text-white hover:bg-[#f3f4f6] dark:hover:bg-white/8"
            }`}
          >
            {focusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{focusMode ? "Exit Live" : "Full Screen"}</span>
          </button>
        </div>
      </div>

      {/* Main Content Body */}
      <div
        className={
          focusMode
            ? "flex-1 w-full max-w-2xl flex flex-col items-center justify-center gap-8"
            : "flex-1 overflow-y-auto px-5 py-5"
        }
      >
        <div className={focusMode ? "w-full flex flex-col items-center gap-6" : "mx-auto max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-5"}>
          {/* LEFT / CENTER: ChatGPT-style Living Voice Orb Stage */}
          <div className={focusMode ? "flex flex-col items-center text-center space-y-6" : "lg:col-span-5 flex flex-col gap-4"}>
            <div
              className={
                focusMode
                  ? "flex flex-col items-center space-y-7"
                  : "rounded-3xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#161820] p-6 flex flex-col items-center text-center space-y-5 shadow-sm"
              }
            >
              {/* Animated Orb Container */}
              <div className="relative flex items-center justify-center h-52 w-52">
                {/* Ambient Outer Halo */}
                <div
                  className={`absolute inset-2 rounded-full bg-gradient-to-tr ${orbGradient} opacity-25 blur-2xl transition-all duration-300 ${
                    orbState !== "idle" ? "animate-pulse" : ""
                  }`}
                  style={{ transform: `scale(${orbScale * 1.15})` }}
                />

                {/* Orbiting Ring when Thinking / Executing */}
                {(orbState === "thinking" || orbState === "executing") && (
                  <div className="absolute inset-3 rounded-full border-2 border-dashed border-[#5b5ce6]/50 animate-spin" />
                )}

                {/* Living Interactive Sphere */}
                <button
                  type="button"
                  onClick={() => void startVoiceListen()}
                  aria-label={orbState === "listening" ? "Stop listening" : "Start voice conversation"}
                  style={{ transform: `scale(${orbScale})` }}
                  className={`relative flex h-36 w-36 items-center justify-center rounded-full bg-gradient-to-br ${orbGradient} text-white transition-transform duration-150 cursor-pointer ring-4 ring-white/30 dark:ring-white/15`}
                >
                  {/* Gloss highlight like ChatGPT cloud sphere */}
                  <div className="pointer-events-none absolute top-3 left-6 h-12 w-16 rounded-full bg-white/35 blur-md" />
                  <div className="pointer-events-none absolute bottom-4 right-5 h-10 w-12 rounded-full bg-indigo-950/20 blur-md" />

                  <div className="relative z-10 flex flex-col items-center gap-1">
                    {orbState === "thinking" || orbState === "executing" ? (
                      <Loader2 className="h-9 w-9 animate-spin" />
                    ) : orbState === "listening" ? (
                      <MicOff className="h-9 w-9" />
                    ) : orbState === "speaking" ? (
                      <AudioLines className="h-10 w-10 animate-pulse" />
                    ) : (
                      <Mic className="h-9 w-9" />
                    )}
                  </div>
                </button>
              </div>

              {/* Live Status & Interim Caption */}
              <div className="space-y-1.5 min-h-[48px]">
                <p className={`text-sm font-semibold ${focusMode ? "text-white" : "text-[#111217] dark:text-white"}`}>
                  {statusLabel}
                </p>
                {interimTranscript ? (
                  <p className="text-xs italic text-sky-500 dark:text-sky-400">
                    &ldquo;{interimTranscript}&rdquo;
                  </p>
                ) : (
                  <p className={`text-xs ${focusMode ? "text-white/55" : "text-[#5a5f6d] dark:text-[#9ca3af]"}`}>
                    {orbState === "speaking"
                      ? "Tap orb anytime to interrupt"
                      : status?.tts.engine === "system-sapi5"
                        ? "Offline Windows Voice active • Ready for PC tasks"
                        : status?.tts.engine === "piper"
                          ? "Offline Piper Neural Voice active"
                          : "Live Voice Agent ready"}
                  </p>
                )}
              </div>

              {/* Action Controls under Orb */}
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void startVoiceListen()}
                  className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold transition cursor-pointer ${
                    orbState === "listening"
                      ? "bg-red-500 text-white hover:bg-red-600"
                      : "bg-[#111217] dark:bg-white text-white dark:text-[#111217] hover:opacity-90"
                  }`}
                >
                  {orbState === "listening" ? (
                    <>
                      <Square className="h-3.5 w-3.5 fill-current" />
                      <span>Stop Listening</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" />
                      <span>Speak Now</span>
                    </>
                  )}
                </button>

                {orbState === "speaking" && (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-4 py-2.5 text-xs font-semibold text-red-500 hover:bg-red-500/25 cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>Stop</span>
                  </button>
                )}
              </div>

              {error && (
                <div className="w-full rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300 text-left flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span className="flex-1">{error}</span>
                  <button type="button" onClick={() => setError("")} className="cursor-pointer opacity-70 hover:opacity-100">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Active Reminders & Timers (shown in normal mode) */}
            {!focusMode && reminders.length > 0 && (
              <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#161820] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold flex items-center gap-1.5">
                    <Bell className="h-3.5 w-3.5 text-[#5b5ce6]" />
                    Active Timers &amp; Reminders
                  </span>
                  <span className="text-[11px] text-[#8b91a0]">{reminders.length}</span>
                </div>
                <div className="space-y-1.5">
                  {reminders.map((r) => (
                    <div
                      key={r.id}
                      className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs ${
                        r.status === "fired"
                          ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                          : "bg-[#f8f9fc] dark:bg-[#0f1015]"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{r.message}</p>
                        <p className="text-[10px] opacity-75">
                          {r.status === "fired" ? "Triggered!" : `Due at ${r.due_label}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDismissReminder(r.id)}
                        className="rounded-md p-1 opacity-60 hover:opacity-100 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Quick Voice Task Chips (hidden in Focus Mode) */}
            {!focusMode && (
              <div className="rounded-2xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#161820] p-4 space-y-2.5">
                <p className="text-xs font-semibold text-[#5a5f6d] dark:text-[#9ca3af]">
                  Instant PC Voice Tasks (click or speak)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_TASKS.map((t) => {
                    const Icon = t.icon;
                    return (
                      <button
                        key={t.label}
                        type="button"
                        disabled={orbState === "thinking" || orbState === "executing"}
                        onClick={() => void runVoiceAgent(t.prompt)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#0f1015] px-3 py-1.5 text-[11px] font-medium hover:border-[#5b5ce6]/50 hover:text-[#5b5ce6] transition disabled:opacity-40 cursor-pointer"
                      >
                        <Icon className="h-3 w-3" />
                        <span>{t.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: Live Voice Transcript + Executed PC Action Cards (hidden in Focus Mode unless latest message) */}
          {focusMode ? (
            history.length > 0 && (
              <div className="w-full max-w-xl rounded-2xl border border-white/10 bg-white/5 px-5 py-4 text-center">
                <p className="text-xs uppercase tracking-wider text-white/50">
                  {history[history.length - 1].role === "user" ? "You said" : "ZOONIE"}
                </p>
                <p className="mt-1 text-sm text-white/95">{history[history.length - 1].text}</p>
              </div>
            )
          ) : (
            <div className="lg:col-span-7 flex flex-col rounded-3xl border border-[#e5e7eb] dark:border-white/10 bg-white dark:bg-[#161820] overflow-hidden min-h-[480px] shadow-sm">
              <div className="flex items-center justify-between border-b border-[#e5e7eb] dark:border-white/10 px-5 py-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold">Live Conversation &amp; Task Execution</span>
                  {status && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#f3f4f6] dark:bg-white/8 px-2 py-0.5 text-[10px] text-[#5a5f6d] dark:text-[#a1a7b5]">
                      <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                      {status.tts.engine === "piper"
                        ? "Piper Neural"
                        : status.tts.engine === "system-sapi5"
                          ? "Offline SAPI5"
                          : "Browser Speech"}
                    </span>
                  )}
                </div>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHistory([])}
                    className="text-[11px] text-[#8b91a0] hover:text-red-500 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              {/* Conversation Feed */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {history.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center py-10 space-y-3 text-[#8b91a0]">
                    <AudioLines className="h-8 w-8 text-[#5b5ce6]/60" />
                    <p className="text-sm font-medium text-[#111217] dark:text-white">
                      Talk to ZOONIE — or tell it to control your PC
                    </p>
                    <p className="max-w-md text-xs leading-relaxed">
                      Try saying: &ldquo;Open Notepad&rdquo;, &ldquo;Take a screenshot&rdquo;, &ldquo;Check my CPU and battery&rdquo;,
                      &ldquo;Set a timer for 2 minutes&rdquo;, &ldquo;Volume down&rdquo;, &ldquo;Play lofi on YouTube&rdquo;,
                      or &ldquo;Remember that I prefer dark mode&rdquo;.
                    </p>
                  </div>
                ) : (
                  history.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col gap-2 ${msg.role === "user" ? "items-end" : "items-start"}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                          msg.role === "user"
                            ? "bg-[#111217] dark:bg-[#5b5ce6] text-white"
                            : "bg-[#f8f9fc] dark:bg-[#0f1015] border border-[#e5e7eb] dark:border-white/10 text-[#111217] dark:text-[#f3f4f6]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 mb-1">
                          <span className="text-[10px] font-semibold uppercase tracking-wider opacity-65">
                            {msg.role === "user" ? "You" : "ZOONIE Voice"} · {msg.timestamp}
                          </span>
                          {msg.role === "assistant" && msg.text && (
                            <button
                              type="button"
                              onClick={() => void speakLocally(msg.spokenText || msg.text)}
                              title="Speak aloud"
                              className="rounded-md p-1 text-[#5b5ce6] hover:bg-[#5b5ce6]/12 cursor-pointer"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        <p className="whitespace-pre-wrap">{msg.text || (orbState === "thinking" ? "..." : "")}</p>

                        {/* Executed PC Task Action Cards */}
                        {msg.actions && msg.actions.length > 0 && (
                          <div className="mt-3 space-y-2">
                            {msg.actions.map((act, idx) => {
                              const imgUrl =
                                typeof act.data?.image_url === "string"
                                  ? `${API_BASE}${act.data.image_url}`
                                  : null;
                              const cKey = `${msg.id}_${idx}`;
                              return (
                                <div
                                  key={cKey}
                                  className={`rounded-xl border p-3 text-xs ${
                                    act.status === "done"
                                      ? "border-emerald-500/30 bg-emerald-500/8"
                                      : act.status === "needs_confirm"
                                        ? "border-amber-500/35 bg-amber-500/10"
                                        : "border-red-500/30 bg-red-500/8"
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-mono text-[11px] font-semibold uppercase">
                                      {act.tool.replaceAll("_", " ")}
                                    </span>
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                        act.status === "done"
                                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                          : act.status === "needs_confirm"
                                            ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                                            : "bg-red-500/15 text-red-600 dark:text-red-400"
                                      }`}
                                    >
                                      {act.status === "done" && <Check className="h-3 w-3" />}
                                      {act.status === "needs_confirm" && <ShieldAlert className="h-3 w-3" />}
                                      {act.status.replace("_", " ")}
                                    </span>
                                  </div>
                                  <p className="mt-1 opacity-90">{act.summary}</p>

                                  {imgUrl && (
                                    <div className="mt-2 overflow-hidden rounded-lg border border-black/10 dark:border-white/10">
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img
                                        src={imgUrl}
                                        alt="PC Screenshot"
                                        className="max-h-48 w-full object-cover"
                                      />
                                    </div>
                                  )}

                                  {act.status === "needs_confirm" && act.confirm_payload && !act.confirmed_done && (
                                    <div className="mt-2.5 flex items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={confirmingKey === cKey}
                                        onClick={() => void handleConfirmAction(msg.id, idx, act.confirm_payload!)}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#111217] dark:bg-white px-3 py-1.5 text-[11px] font-semibold text-white dark:text-[#111217] hover:opacity-90 cursor-pointer"
                                      >
                                        {confirmingKey === cKey ? (
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                          <Check className="h-3 w-3" />
                                        )}
                                        <span>Approve &amp; Run on PC</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
                <div ref={feedEndRef} />
              </div>

              {/* Type-or-Speak Command Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const val = textInput.trim();
                  if (!val) return;
                  setTextInput("");
                  void runVoiceAgent(val);
                }}
                className="flex items-center gap-2 border-t border-[#e5e7eb] dark:border-white/10 bg-[#f8f9fc] dark:bg-[#12131a] p-3"
              >
                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Speak with the orb or type any PC task / question (e.g. 'open calculator', 'check CPU')..."
                  className="flex-1 rounded-xl border border-[#e5e7eb] dark:border-white/12 bg-white dark:bg-[#1b1d23] px-3.5 py-2 text-xs outline-none focus:border-[#5b5ce6]"
                />
                <button
                  type="submit"
                  disabled={!textInput.trim() || orbState === "thinking" || orbState === "executing"}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#5b5ce6] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send</span>
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
