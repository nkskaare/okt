import type { Line } from "../src/core/interpret.ts";

interface Said {
  id: string;
  text: string;
  replyTo?: string;
  asked?: string[];
  question?: "open" | "later" | "settled";
}
export const isAsking = (m: Said) => m.question === "open" || m.question === "later";

/** What was said and asked before this message, from the first one in the thread. */
export function threadBefore(message: Said, messages: Said[]): Line[] {
  const at = messages.findIndex((m) => m.id === message.replyTo);
  const before = messages[at];
  if (!before) return [];
  // Replies only go back in time, so this ends.
  return [...threadBefore(before, messages.slice(0, at)), { from: "user", text: before.text }, ...(before.asked ?? []).map((text): Line => ({ from: "app", text }))];
}
