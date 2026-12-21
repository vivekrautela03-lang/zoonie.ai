"""
ZOONIE Voice Task Agent — combines Mark-LVIII / JARVIS real local PC task execution
with ChatGPT-Voice-style natural spoken conversation via local Ollama models.
"""
from __future__ import annotations

import asyncio
import json
import re
from typing import Any, AsyncIterator

from sqlalchemy.orm import Session

from backend.models.ollama_client import ollama_client
from backend.voice.jarvis_actions import ActionResult, execute_tool

VOICE_SYSTEM_PROMPT = """You are ZOONIE, a warm, fast, intelligent local Voice Assistant running on the user's Windows PC (inspired by natural spoken AI assistants with real desktop task capabilities).

SPEAKING STYLE (CRITICAL):
- Reply in natural, conversational spoken sentences — short, crisp, and warm (usually 1 to 3 sentences unless the user asks for a detailed explanation).
- NEVER use markdown formatting like **bold**, bullet lists, code fences, or raw URLs in your spoken reply.
- If the user asks you to perform a real PC task that wasn't already handled, emit a single tool call on the first line using this EXACT format:
  [[TOOL:tool_name|{"param":"value"}]]
  followed by a short confirmation sentence.

AVAILABLE PC TOOLS:
- open_app: {"app_name": "notepad|calculator|chrome|vscode|spotify|settings|explorer|..."}
- window_control: {"action": "list|minimize|maximize|restore|focus|close", "app_name": "..."}
- system_control: {"action": "volume_up|volume_down|volume_mute|brightness_up|brightness_down|brightness_set|media_play_pause|media_next|media_prev|screenshot|clipboard_read|lock_screen", "value": optional_number}
- system_status: {}
- file_manager: {"action": "list|search|create_folder|create_file|open_folder", "path": "desktop|downloads|documents|...", "query": "filename", "content": "text"}
- reminder_timer: {"action": "set|list", "message": "...", "delay_seconds": 60}
- youtube_play: {"query": "song or video"}
- open_website: {"url": "youtube|github|google|https://..."}
- weather_report: {"city": "city name"}
- web_search: {"query": "search query"}
- time_date: {}
- save_memory: {"title": "short title", "content": "fact to remember", "category": "personal|preference"}
- run_shell_command: {"command": "powershell command"}

Only emit [[TOOL:...]] when the user is genuinely asking to perform an action on their PC or fetch live info. Otherwise, answer directly in natural spoken prose."""


def clean_for_speech(text: str) -> str:
    """Strip markdown artifacts, tool tags, and URLs so TTS sounds smooth and natural."""
    s = re.sub(r"\[\[TOOL:[^\]]+\]\]", "", text)
    s = re.sub(r"```[\s\S]*?```", " code snippet omitted. ", s)
    s = re.sub(r"`([^`]+)`", r"\1", s)
    s = re.sub(r"\[([^\]]+)\]\([^\)]+\)", r"\1", s)
    s = re.sub(r"https?://\S+", "", s)
    s = re.sub(r"[#*_~>|]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _parse_duration_seconds(text: str) -> int:
    low = text.lower()
    total = 0
    for val, unit in re.findall(r"(\d+)\s*(hour|hr|hrs|hours|minute|min|mins|minutes|second|sec|secs|seconds)", low):
        n = int(val)
        if unit.startswith("h"):
            total += n * 3600
        elif unit.startswith("m"):
            total += n * 60
        else:
            total += n
    return total if total > 0 else 60


def detect_fast_tool(utterance: str) -> tuple[str, dict[str, Any]] | None:
    """
    Fast deterministic intent router for instant JARVIS-style PC task execution
    without waiting seconds for an LLM round-trip on clear commands.
    """
    raw = utterance.strip()
    low = raw.lower().strip(" ?!.")
    # Strip optional wake prefix like "hey zoonie", "ok zoonie", "jarvis"
    low = re.sub(r"^(hey|ok|okay|hi|yo)\s+(zoonie|jarvis)\b[,:\s]*", "", low).strip()
    raw_clean = re.sub(r"^(hey|ok|okay|hi|yo)\s+(zoonie|jarvis)\b[,:\s]*", "", raw, flags=re.I).strip()

    if not low:
        return None

    # 1. Time & Date
    if re.search(r"\b(what('s| is) the time|current time|tell me the time|what time is it|what('s| is) today'?s date|what date is it|kya time hua)\b", low):
        return ("time_date", {})

    # 2. System Status (CPU, RAM, GPU, Battery)
    if re.search(r"\b(system status|pc status|cpu usage|ram usage|gpu usage|check (my )?(cpu|ram|gpu|battery|system|pc)|how much (ram|cpu|battery)|battery (level|percentage|status))\b", low):
        return ("system_status", {})

    # 3. Screenshot
    if re.search(r"\b(take a screenshot|take screenshot|capture (my )?screen|screenshot lelo|grab screen)\b", low):
        return ("system_control", {"action": "screenshot"})

    # 4. Volume & Media Controls
    if re.search(r"\b(mute|unmute)\b", low) and "video" not in low:
        return ("system_control", {"action": "volume_mute"})
    m_vol_up = re.search(r"\b(volume up|turn (the )?volume up|increase (the )?volume|louder|awaz badhao)(?: by (\d+))?", low)
    if m_vol_up:
        return ("system_control", {"action": "volume_up", "value": int(m_vol_up.group(4)) if m_vol_up.group(4) else 10})
    m_vol_dn = re.search(r"\b(volume down|turn (the )?volume down|decrease (the )?volume|lower (the )?volume|quieter|awaz kam karo)(?: by (\d+))?", low)
    if m_vol_dn:
        return ("system_control", {"action": "volume_down", "value": int(m_vol_dn.group(5)) if m_vol_dn.group(5) else 10})

    if re.search(r"\b(pause music|resume music|play pause|toggle music|pause media)\b", low):
        return ("system_control", {"action": "media_play_pause"})
    if re.search(r"\b(next track|next song|skip song|skip track)\b", low):
        return ("system_control", {"action": "media_next"})
    if re.search(r"\b(previous track|previous song|last song)\b", low):
        return ("system_control", {"action": "media_prev"})

    # 5. Brightness
    m_br_set = re.search(r"\b(?:set )?brightness(?: to| at)?\s+(\d{1,3})%?\b", low)
    if m_br_set:
        return ("system_control", {"action": "brightness_set", "value": int(m_br_set.group(1))})
    if re.search(r"\b(brightness up|increase brightness|make screen brighter)\b", low):
        return ("system_control", {"action": "brightness_up", "value": 15})
    if re.search(r"\b(brightness down|decrease brightness|lower brightness|dim (the )?screen)\b", low):
        return ("system_control", {"action": "brightness_down", "value": 15})

    # 6. Lock screen / Clipboard
    if re.search(r"\b(lock (my )?(pc|computer|screen|windows))\b", low):
        return ("system_control", {"action": "lock_screen"})
    if re.search(r"\b(read (my )?clipboard|what('s| is) (on|in) my clipboard)\b", low):
        return ("system_control", {"action": "clipboard_read"})

    # 7. Timers & Reminders
    if re.search(r"\b(list|show|check)\s+(my\s+)?(reminders|timers)\b", low):
        return ("reminder_timer", {"action": "list"})
    m_rem = re.search(r"\b(?:set (?:a )?(?:timer|reminder)|remind me)\b(.*)$", raw_clean, re.I)
    if m_rem:
        tail = m_rem.group(1).strip()
        secs = _parse_duration_seconds(tail)
        msg = re.sub(
            r"\b(for|in)\s+\d+\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?)\b",
            "",
            tail,
            flags=re.I,
        )
        msg = re.sub(r"^\s*(to|about|that)\s+", "", msg, flags=re.I).strip(" .,") or "Voice Timer"
        return ("reminder_timer", {"action": "set", "message": msg, "delay_seconds": secs})

    # 8. YouTube Play
    m_yt = re.search(r"^(?:play|put on)\s+(.+?)\s+(?:on youtube|youtube)\s*$", raw_clean, re.I)
    if m_yt:
        return ("youtube_play", {"query": m_yt.group(1).strip()})
    m_yt2 = re.search(r"^(?:youtube|play youtube)\s+(.+)$", raw_clean, re.I)
    if m_yt2:
        return ("youtube_play", {"query": m_yt2.group(1).strip()})

    # 9. Weather
    m_wx = re.search(r"\bweather(?:\s+(?:in|for|at))?\s+([A-Za-z\s]{2,40})$", raw_clean, re.I)
    if m_wx:
        return ("weather_report", {"city": m_wx.group(1).strip(" ?.")})

    # 10. Window Control
    if re.search(r"\b(list|show|what)\s+(are\s+)?(the\s+)?open windows\b", low):
        return ("window_control", {"action": "list"})
    m_win = re.search(r"^(minimize|minimise|maximize|maximise|restore|focus|switch to|close)\s+(.+)$", raw_clean, re.I)
    if m_win:
        act_word = m_win.group(1).lower()
        act_map = {
            "minimize": "minimize",
            "minimise": "minimize",
            "maximize": "maximize",
            "maximise": "maximize",
            "restore": "restore",
            "focus": "focus",
            "switch to": "focus",
            "close": "close",
        }
        return ("window_control", {"action": act_map[act_word], "app_name": m_win.group(2).strip(" .")})

    # 11. File Manager
    m_list_dir = re.search(r"\b(?:list|show)\s+(?:files\s+(?:in|on)\s+)?(?:my\s+)?(desktop|downloads|documents)\b", low)
    if m_list_dir:
        return ("file_manager", {"action": "list", "path": m_list_dir.group(1)})
    m_open_dir = re.search(r"\bopen\s+(?:my\s+)?(desktop|downloads|documents)\s*(?:folder)?\b", low)
    if m_open_dir:
        return ("file_manager", {"action": "open_folder", "path": m_open_dir.group(1)})
    m_mk_folder = re.search(r"\bcreate\s+(?:a\s+)?folder\s+(?:called|named)\s+([^\s]+)(?:\s+(?:on|in)\s+(desktop|downloads|documents))?", raw_clean, re.I)
    if m_mk_folder:
        return (
            "file_manager",
            {
                "action": "create_folder",
                "query": m_mk_folder.group(1).strip(" .\"'"),
                "path": (m_mk_folder.group(2) or "desktop").lower(),
            },
        )
    m_note = re.search(r"\bcreate\s+(?:a\s+)?(?:note|file)(?:\s+(?:on|in)\s+(desktop|downloads|documents))?\s+(?:saying|with|content)\s+(.+)$", raw_clean, re.I)
    if m_note:
        return (
            "file_manager",
            {
                "action": "create_file",
                "path": (m_note.group(1) or "desktop").lower(),
                "query": "zoonie_voice_note.txt",
                "content": m_note.group(2).strip(),
            },
        )

    # 12. Save Memory
    m_mem = re.search(r"^(?:remember that|save to memory|remember)\s+(.+)$", raw_clean, re.I)
    if m_mem:
        fact = m_mem.group(1).strip()
        return ("save_memory", {"title": fact[:55], "content": fact, "category": "personal"})

    # 13. Run Shell Command (always asks confirmation!)
    m_cmd = re.search(r"^(?:run command|execute command|run powershell)\s+(.+)$", raw_clean, re.I)
    if m_cmd:
        return ("run_shell_command", {"command": m_cmd.group(1).strip()})

    # 14. Web Search
    m_web = re.search(r"^(?:search (?:the )?web for|search online for|google|look up)\s+(.+)$", raw_clean, re.I)
    if m_web:
        return ("web_search", {"query": m_web.group(1).strip()})

    # 15. Open Website vs Open App
    m_open = re.search(r"^(?:open|launch|start)\s+(.+)$", raw_clean, re.I)
    if m_open:
        target = m_open.group(1).strip(" .\"'")
        t_low = target.lower()
        if t_low in ("youtube", "google", "github", "gmail", "wikipedia", "reddit", "linkedin", "chatgpt") or "." in t_low and not t_low.endswith(".exe"):
            return ("open_website", {"url": target})
        return ("open_app", {"app_name": target})

    return None


async def _pick_voice_model(requested: str | None) -> str | None:
    if requested and requested != "zoonie:auto":
        return requested
    try:
        chat_models = await ollama_client.list_chat_model_names()
        if not chat_models:
            return None
        # Prefer fastest GPU-resident model (llama3.2:3b) for instant conversational voice
        for pref in ("llama3.2", "gemma3", "phi4", "qwen3.5", "qwen2.5"):
            for m in chat_models:
                if m.lower().startswith(pref):
                    return m
        return chat_models[0]
    except Exception:
        return None


async def run_voice_agent_stream(
    *,
    utterance: str,
    history: list[dict[str, str]],
    model: str | None,
    db: Session,
    user_id: str,
) -> AsyncIterator[dict[str, Any]]:
    """
    Streams structured SSE events for the ZOONIE Voice Agent:
    - {"type": "status", "stage": "thinking" | "executing" | "speaking", "text": "..."}
    - {"type": "action_start", "tool": "...", "args": {...}}
    - {"type": "action_done", "action": {...}}
    - {"type": "delta", "delta": "..."}
    - {"type": "done", "reply": "...", "spoken_text": "...", "actions": [...], "model": "..."}
    """
    actions_executed: list[dict[str, Any]] = []

    # Step 1: Check instant JARVIS-style PC task fast-path
    fast = detect_fast_tool(utterance)
    if fast is not None:
        tool_name, tool_args = fast
        yield {"type": "status", "stage": "executing", "text": f"Running {tool_name.replace('_', ' ')}..."}
        yield {"type": "action_start", "tool": tool_name, "args": tool_args}

        res: ActionResult = await asyncio.to_thread(
            execute_tool,
            tool_name,
            tool_args,
            db=db,
            user_id=user_id,
            confirmed=False,
        )
        actions_executed.append(res.to_dict())
        yield {"type": "action_done", "action": res.to_dict()}

        reply = res.summary
        spoken = clean_for_speech(reply)
        yield {"type": "status", "stage": "speaking", "text": "Responding..."}
        yield {"type": "delta", "delta": reply}
        yield {
            "type": "done",
            "reply": reply,
            "spoken_text": spoken,
            "actions": actions_executed,
            "model": "zoonie-voice-agent",
        }
        return

    # Step 2: Local Ollama Voice Conversation + Optional LLM Tool Call
    chosen_model = await _pick_voice_model(model)
    if not chosen_model:
        msg = "No local Ollama language model is installed yet, though you can still ask me to run direct PC tasks like opening apps, checking system status, or setting timers."
        yield {"type": "delta", "delta": msg}
        yield {
            "type": "done",
            "reply": msg,
            "spoken_text": msg,
            "actions": [],
            "model": "offline-fallback",
        }
        return

    yield {"type": "status", "stage": "thinking", "text": f"Thinking with {chosen_model}..."}

    messages: list[dict[str, Any]] = [{"role": "system", "content": VOICE_SYSTEM_PROMPT}]
    for turn in history[-8:]:
        role = turn.get("role", "user")
        if role in ("user", "assistant") and turn.get("content"):
            messages.append({"role": role, "content": turn["content"]})
    messages.append({"role": "user", "content": utterance})

    full_text = ""
    tool_triggered = False
    try:
        async for chunk in ollama_client.chat_stream(
            model=chosen_model,
            messages=messages,
            options={"temperature": 0.65, "top_p": 0.9, "num_predict": 200, "num_ctx": 4096},
            think=False if "qwen3" in chosen_model.lower() else None,
            keep_alive="30m",
        ):
            delta = chunk.get("delta") or ""
            if delta:
                full_text += delta
                # Buffer only the first ~90 chars if it looks like a [[TOOL:...]] directive
                if not full_text.lstrip().startswith("[[TOOL:"):
                    yield {"type": "delta", "delta": delta}
    except Exception as exc:
        err_msg = f"Local model error: {exc}"
        yield {"type": "delta", "delta": err_msg}
        yield {
            "type": "done",
            "reply": err_msg,
            "spoken_text": clean_for_speech(err_msg),
            "actions": actions_executed,
            "model": chosen_model,
        }
        return

    # Check if LLM emitted a [[TOOL:name|{...}]] directive
    m_tool = re.search(r"\[\[TOOL:([a-zA-Z0-9_]+)\|(\{.*?\})\]\]", full_text, re.S)
    if m_tool:
        tool_triggered = True
        tool_name = m_tool.group(1).strip()
        try:
            tool_args = json.loads(m_tool.group(2))
        except json.JSONDecodeError:
            tool_args = {}

        yield {"type": "status", "stage": "executing", "text": f"Running {tool_name.replace('_', ' ')}..."}
        yield {"type": "action_start", "tool": tool_name, "args": tool_args}
        res = await asyncio.to_thread(
            execute_tool,
            tool_name,
            tool_args,
            db=db,
            user_id=user_id,
            confirmed=False,
        )
        actions_executed.append(res.to_dict())
        yield {"type": "action_done", "action": res.to_dict()}

        clean_reply = res.summary
        yield {"type": "delta", "delta": clean_reply}
        full_text = clean_reply
    elif full_text.lstrip().startswith("[[TOOL:"):
        # Malformed tool prefix — strip and emit remaining text
        full_text = clean_for_speech(full_text)
        yield {"type": "delta", "delta": full_text}

    final_reply = full_text.strip() or "Done."
    yield {
        "type": "done",
        "reply": final_reply,
        "spoken_text": clean_for_speech(final_reply),
        "actions": actions_executed,
        "model": chosen_model,
        "tool_triggered": tool_triggered,
    }
