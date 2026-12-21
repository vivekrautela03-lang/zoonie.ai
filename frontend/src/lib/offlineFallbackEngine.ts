"use client";

import { getOfflineMessages, listOfflineConversations } from "@/lib/offlineStore";

/**
 * ZOONIE Zero-Download Built-In Offline Engine.
 *
 * Guarantees ZOONIE ALWAYS answers cleanly even when the device is in Airplane Mode
 * BEFORE the user has downloaded the 198 MB neural WebGPU/WASM model into IndexedDB.
 * Once any on-device neural model IS cached, ZOONIE uses the full neural LLM automatically.
 */

function safeEvalMath(expr: string): number | null {
  // Strictly allow digits, operators, parentheses, decimal points, whitespace, and basic Math constants/functions
  const cleaned = expr
    .toLowerCase()
    .replace(/\bpi\b/g, String(Math.PI))
    .replace(/\bsqrt\s*\(/g, "Math.sqrt(")
    .replace(/\babs\s*\(/g, "Math.abs(")
    .replace(/\bpow\s*\(/g, "Math.pow(")
    .replace(/\bsin\s*\(/g, "Math.sin(")
    .replace(/\bcos\s*\(/g, "Math.cos(")
    .replace(/\btan\s*\(/g, "Math.tan(")
    .replace(/\blog\s*\(/g, "Math.log10(")
    .replace(/\bln\s*\(/g, "Math.log(")
    .replace(/[×x]/g, "*")
    .replace(/[÷]/g, "/")
    .replace(/\^/g, "**")
    .trim();

  if (!/^[0-9+\-*/().\s,Mathsqrtabspowsincostanlog10*]+$/.test(cleaned)) return null;
  if (!/\d/.test(cleaned)) return null;

  try {
    // eslint-disable-next-line no-new-func
    const val = Function(`"use strict"; return (${cleaned});`)();
    if (typeof val === "number" && Number.isFinite(val)) return val;
    return null;
  } catch {
    return null;
  }
}

function tryUnitConversion(prompt: string): string | null {
  const m = prompt
    .trim()
    .match(
      /(?:convert\s+)?(-?\d+(?:\.\d+)?)\s*(km|kilometers?|mi|miles?|m|meters?|ft|feet|cm|in|inches?|kg|kilograms?|lb|lbs|pounds?|g|grams?|oz|ounces?|c|celsius|f|fahrenheit|gb|mb|tb|kb)\s+(?:to|in)\s+(km|kilometers?|mi|miles?|m|meters?|ft|feet|cm|in|inches?|kg|kilograms?|lb|lbs|pounds?|g|grams?|oz|ounces?|c|celsius|f|fahrenheit|gb|mb|tb|kb)\b/i
    );
  if (!m) return null;

  const val = Number(m[1]);
  const from = m[2].toLowerCase().replace(/s$/, "");
  const to = m[3].toLowerCase().replace(/s$/, "");

  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(4).replace(/\.?0+$/, ""));

  // Temperature
  if ((from === "c" || from === "celsius") && (to === "f" || to === "fahrenheit")) {
    return `**${val}°C = ${fmt((val * 9) / 5 + 32)}°F**`;
  }
  if ((from === "f" || from === "fahrenheit") && (to === "c" || to === "celsius")) {
    return `**${val}°F = ${fmt(((val - 32) * 5) / 9)}°C**`;
  }

  // Length -> meters
  const lenToM: Record<string, number> = {
    km: 1000, kilometer: 1000, mi: 1609.344, mile: 1609.344,
    m: 1, meter: 1, ft: 0.3048, feet: 0.3048, cm: 0.01, in: 0.0254, inche: 0.0254,
  };
  if (lenToM[from] && lenToM[to]) {
    const out = (val * lenToM[from]) / lenToM[to];
    return `**${val} ${m[2]} = ${fmt(out)} ${m[3]}**`;
  }

  // Weight -> grams
  const wtToG: Record<string, number> = {
    kg: 1000, kilogram: 1000, g: 1, gram: 1, lb: 453.59237, pound: 453.59237, oz: 28.349523, ounce: 28.349523,
  };
  if (wtToG[from] && wtToG[to]) {
    const out = (val * wtToG[from]) / wtToG[to];
    return `**${val} ${m[2]} = ${fmt(out)} ${m[3]}**`;
  }

  // Data -> bytes (1024-based)
  const dataToKB: Record<string, number> = { kb: 1, mb: 1024, gb: 1024 * 1024, tb: 1024 * 1024 * 1024 };
  if (dataToKB[from] && dataToKB[to]) {
    const out = (val * dataToKB[from]) / dataToKB[to];
    return `**${val} ${m[2].toUpperCase()} = ${fmt(out)} ${m[3].toUpperCase()}**`;
  }

  return null;
}

const OFFLINE_KNOWLEDGE: Array<{ match: RegExp; title: string; answer: string }> = [
  {
    match: /\bgravity|gravitation\b/i,
    title: "Gravity",
    answer:
      "Gravity is the fundamental attractive force between objects with mass or energy. On Earth it accelerates falling objects at roughly **9.81 m/s²**, keeps planets in orbit around stars, and in Einstein's general relativity is described as the curvature of spacetime caused by mass.",
  },
  {
    match: /\bphotosynthesis\b/i,
    title: "Photosynthesis",
    answer:
      "Photosynthesis is the process by which plants, algae, and certain bacteria convert sunlight, water ($H_2O$), and carbon dioxide ($CO_2$) into glucose and oxygen ($O_2$) inside chloroplasts using chlorophyll.",
  },
  {
    match: /\bpython\b.*\b(reverse|palindrome|fibonacci|sort|factorial|prime|hello world)\b/i,
    title: "Python Code",
    answer: "",
  },
  {
    match: /\b(who are you|what is zoonie|about zoonie|your name)\b/i,
    title: "ZOONIE",
    answer:
      "I'm **ZOONIE**, your personal offline-first AI assistant. I run locally on your device for private chat, coding, voice, and document search — even without an internet connection.",
  },
];

function tryOfflineCodeTemplate(prompt: string): string | null {
  const p = prompt.toLowerCase();
  if (/\breverse\b.*\bstring\b|\bstring\b.*\breverse\b/.test(p)) {
    if (/\bjavascript|js|typescript|ts\b/.test(p)) {
      return `Here is a clean JavaScript function to reverse a string:\n\n\`\`\`javascript\nfunction reverseString(str) {\n  return [...str].reverse().join("");\n}\n\nconsole.log(reverseString("ZOONIE")); // "EINOOZ"\n\`\`\``;
    }
    return `Here is a clean Python function to reverse a string:\n\n\`\`\`python\ndef reverse_string(s: str) -> str:\n    return s[::-1]\n\nprint(reverse_string("ZOONIE"))  # EINOOZ\n\`\`\``;
  }
  if (/\bfibonacci\b/.test(p)) {
    return `Here is a fast Python Fibonacci generator:\n\n\`\`\`python\ndef fibonacci(n: int) -> list[int]:\n    a, b = 0, 1\n    seq = []\n    for _ in range(n):\n        seq.append(a)\n        a, b = b, a + b\n    return seq\n\nprint(fibonacci(10))\n\`\`\``;
  }
  if (/\bfactorial\b/.test(p)) {
    return `\`\`\`python\ndef factorial(n: int) -> int:\n    result = 1\n    for i in range(2, n + 1):\n        result *= i\n    return result\n\nprint(factorial(5))  # 120\n\`\`\``;
  }
  if (/\bprime\b/.test(p)) {
    return `\`\`\`python\ndef is_prime(n: int) -> bool:\n    if n < 2:\n        return False\n    for i in range(2, int(n ** 0.5) + 1):\n        if n % i == 0:\n            return False\n    return True\n\nprint([x for x in range(2, 30) if is_prime(x)])\n\`\`\``;
  }
  if (/\bhello\s*world\b/.test(p) && /\bpython|js|javascript|html|c\+\+|java\b/.test(p)) {
    if (/\bhtml\b/.test(p)) {
      return `\`\`\`html\n<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>Hello</title></head>\n<body><h1>Hello, World!</h1></body>\n</html>\n\`\`\``;
    }
    if (/\bjavascript|js\b/.test(p)) {
      return `\`\`\`javascript\nconsole.log("Hello, World!");\n\`\`\``;
    }
    return `\`\`\`python\nprint("Hello, World!")\n\`\`\``;
  }
  return null;
}

function searchSavedOfflineChats(query: string): string | null {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 3 && !["what", "when", "where", "about", "explain", "tell", "from", "with", "that", "this"].includes(w));
  if (words.length === 0) return null;

  const convs = listOfflineConversations();
  for (const c of convs.slice(0, 15)) {
    const msgs = getOfflineMessages(c.id);
    for (const m of msgs) {
      if (m.role !== "assistant" || m.content.length < 30) continue;
      const low = m.content.toLowerCase();
      const hits = words.filter((w) => low.includes(w)).length;
      if (hits >= Math.min(2, words.length)) {
        return `From your saved offline chat (**${c.title}**):\n\n${m.content.slice(0, 600)}`;
      }
    }
  }
  return null;
}

export function answerWithZeroDownloadOfflineEngine(prompt: string): {
  content: string;
  needsModelDownloadHint: boolean;
} {
  const clean = prompt.trim();
  const low = clean.toLowerCase().replace(/[?!.]+$/g, "");

  // 1. Greetings
  if (/^(hi|hello|hey|yo|good morning|good afternoon|good evening|namaste|hii+|heyy+)$/.test(low)) {
    return {
      content:
        "Hey! I'm **ZOONIE** running offline on your device. I can do math, unit conversions, date/time, code snippets, and search your saved chats right now — and once you cache the **198 MB Offline AI model** while online (tap **Enable Offline AI** in the top bar), full neural chat works 100% in Airplane Mode too!",
      needsModelDownloadHint: false,
    };
  }

  // 2. Date / Time
  if (/\b(what time|current time|time is it|today'?s date|what date|what day is it)\b/i.test(clean)) {
    const now = new Date();
    return {
      content: `It is **${now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}** on **${now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" })}** (local device clock).`,
      needsModelDownloadHint: false,
    };
  }

  // 3. Unit Conversion
  const unitAns = tryUnitConversion(clean);
  if (unitAns) {
    return { content: unitAns, needsModelDownloadHint: false };
  }

  // 4. Percentage & Math Evaluator
  const pctMatch = clean.match(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/i);
  if (pctMatch) {
    const res = (Number(pctMatch[1]) / 100) * Number(pctMatch[2]);
    return {
      content: `**${pctMatch[1]}% of ${pctMatch[2]} = ${Number.isInteger(res) ? res : res.toFixed(4).replace(/\.?0+$/, "")}**`,
      needsModelDownloadHint: false,
    };
  }

  const mathCandidate = clean
    .replace(/^(?:what\s+is|calculate|compute|solve|eval|evaluate)\s+/i, "")
    .replace(/[?=]+$/g, "")
    .trim();
  if (/[+\-*/^×÷()]/.test(mathCandidate) || /^sqrt\(/i.test(mathCandidate)) {
    const val = safeEvalMath(mathCandidate);
    if (val !== null) {
      const fmt = Number.isInteger(val) ? String(val) : val.toFixed(6).replace(/\.?0+$/, "");
      return { content: `**${mathCandidate} = ${fmt}**`, needsModelDownloadHint: false };
    }
  }

  // 5. Common offline code snippets
  const codeAns = tryOfflineCodeTemplate(clean);
  if (codeAns) {
    return { content: codeAns, needsModelDownloadHint: true };
  }

  // 6. Core built-in offline knowledge
  for (const item of OFFLINE_KNOWLEDGE) {
    if (item.answer && item.match.test(clean)) {
      return { content: item.answer, needsModelDownloadHint: true };
    }
  }

  // 7. Search the user's own saved offline chats
  const savedHit = searchSavedOfflineChats(clean);
  if (savedHit) {
    return { content: savedHit, needsModelDownloadHint: true };
  }

  // 8. Honest, helpful setup guidance when truly offline with zero neural model cached yet
  return {
    content:
      `You are currently **offline** and no on-device neural model has been cached in this browser yet.\n\n` +
      `### How to enable full Offline AI on this device (1-time setup):\n` +
      `1. Connect to Wi-Fi or mobile data once.\n` +
      `2. Tap **Enable Offline AI** in the top bar (or open **Models** → **SmolLM2 360M · 198 MB**).\n` +
      `3. Once cached in your device's IndexedDB storage, ZOONIE answers **every prompt, coding task, and follow-up completely offline in Airplane Mode**.\n\n` +
      `*Right now while offline, I can still help immediately with math calculations (e.g. \`125 * 48\` or \`15% of 840\`), unit conversions (e.g. \`100 km to miles\`), local time/date, and searching your saved chats.*`,
    needsModelDownloadHint: true,
  };
}
