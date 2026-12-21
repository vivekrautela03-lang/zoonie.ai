"use client";

/**
 * On-Device Offline Browser Storage (localStorage) so ZOONIE continues working
 * completely offline on mobile phones (even in Airplane Mode!) after installing the PWA.
 */
import type { ChatMessage, ConversationItem, ZoonieUser } from "@/lib/types";

const OFFLINE_USER_KEY = "zoonie_offline_user_v1";
const OFFLINE_CONVS_KEY = "zoonie_offline_convs_v1";
const OFFLINE_MSGS_KEY = "zoonie_offline_msgs_v1";

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getOrCreateOfflineUser(): ZoonieUser {
  if (typeof window === "undefined") {
    return {
      id: "offline_device",
      full_name: "Offline User",
      username: "offline",
      email: null,
      email_verified: false,
      is_guest: true,
      recovery_key_hint: null,
      recovery_key_confirmed: false,
      created_at: new Date().toISOString(),
    };
  }
  const existing = safeParse<ZoonieUser | null>(window.localStorage.getItem(OFFLINE_USER_KEY), null);
  if (existing) return existing;
  const created: ZoonieUser = {
    id: `device_${Math.random().toString(36).slice(2, 10)}`,
    full_name: "Offline Guest",
    username: "offline-device",
    email: null,
    email_verified: false,
    is_guest: true,
    recovery_key_hint: null,
    recovery_key_confirmed: false,
    created_at: new Date().toISOString(),
  };
  window.localStorage.setItem(OFFLINE_USER_KEY, JSON.stringify(created));
  return created;
}

export function saveOfflineUser(user: ZoonieUser) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(OFFLINE_USER_KEY, JSON.stringify(user));
}

export function listOfflineConversations(): ConversationItem[] {
  if (typeof window === "undefined") return [];
  return safeParse<ConversationItem[]>(window.localStorage.getItem(OFFLINE_CONVS_KEY), []);
}

export function saveOfflineConversation(conv: ConversationItem) {
  if (typeof window === "undefined") return;
  const list = listOfflineConversations();
  const idx = list.findIndex((c) => c.id === conv.id);
  if (idx >= 0) list[idx] = conv;
  else list.unshift(conv);
  window.localStorage.setItem(OFFLINE_CONVS_KEY, JSON.stringify(list.slice(0, 60)));
}

export function deleteOfflineConversation(id: string) {
  if (typeof window === "undefined") return;
  const next = listOfflineConversations().filter((c) => c.id !== id);
  window.localStorage.setItem(OFFLINE_CONVS_KEY, JSON.stringify(next));
  const allMsgs = safeParse<Record<string, ChatMessage[]>>(window.localStorage.getItem(OFFLINE_MSGS_KEY), {});
  delete allMsgs[id];
  window.localStorage.setItem(OFFLINE_MSGS_KEY, JSON.stringify(allMsgs));
}

export function getOfflineMessages(convId: string): ChatMessage[] {
  if (typeof window === "undefined") return [];
  const all = safeParse<Record<string, ChatMessage[]>>(window.localStorage.getItem(OFFLINE_MSGS_KEY), {});
  return all[convId] || [];
}

export function appendOfflineMessage(convId: string, msg: ChatMessage) {
  if (typeof window === "undefined") return;
  const all = safeParse<Record<string, ChatMessage[]>>(window.localStorage.getItem(OFFLINE_MSGS_KEY), {});
  const arr = all[convId] || [];
  const idx = arr.findIndex((m) => m.id === msg.id);
  if (idx >= 0) arr[idx] = msg;
  else arr.push(msg);
  all[convId] = arr;
  window.localStorage.setItem(OFFLINE_MSGS_KEY, JSON.stringify(all));
}
