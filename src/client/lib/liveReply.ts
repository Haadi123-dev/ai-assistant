import { useSyncExternalStore } from "react";

// The reply being written right now, per chat, as it streams in. It lives
// outside the pages, so a new chat keeps streaming while the page moves from
// the composer to the chat's own address. The saved messages come from the
// route loaders; this only overlays the text that hasn't been saved yet.

interface LiveReply {
  assistantMessageId: string | null;
  text: string;
}

const replies = new Map<string, LiveReply>();
/** Sends that haven't heard back yet, keyed by chat id or "new:<project>". */
const pending = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

function changed() {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLiveReply(chatId: string | null): LiveReply | null {
  useSyncExternalStore(subscribe, () => version, () => version);
  return chatId ? (replies.get(chatId) ?? null) : null;
}

export function useSendPending(key: string): boolean {
  useSyncExternalStore(subscribe, () => version, () => version);
  return pending.has(key);
}

type StartEvent = {
  type: "start";
  chatId: string;
  assistantMessageId: string;
};
type ReplyEvent =
  | StartEvent
  | { type: "delta"; text: string }
  | { type: "done"; status: string }
  | { type: "error"; message: string };

export class SendError extends Error {}

/**
 * Posts a turn and follows its reply. `onStart` runs once the message is
 * saved (the chat now exists); `onSettled` once the reply has ended, before
 * the live text is dropped, so the caller can reload the saved messages.
 */
export async function runTurn({
  url,
  body,
  pendingKey,
  onStart,
  onSettled,
}: {
  url: string;
  body?: FormData;
  pendingKey: string;
  onStart: (chatId: string) => void | Promise<void>;
  onSettled: () => Promise<void>;
}): Promise<void> {
  pending.add(pendingKey);
  changed();
  let chatId: string | null = null;
  try {
    const response = await fetch(url, { method: "POST", body });
    if (!response.ok || !response.body) {
      const answer = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new SendError(answer?.error ?? "That didn't send. Try again.");
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("data: ")) continue;
        const event = JSON.parse(line.slice(6)) as ReplyEvent;
        if (event.type === "start") {
          chatId = event.chatId;
          replies.set(chatId, { assistantMessageId: event.assistantMessageId, text: "" });
          pending.delete(pendingKey);
          changed();
          await onStart(chatId);
        } else if (event.type === "delta" && chatId) {
          const live = replies.get(chatId);
          if (live) {
            replies.set(chatId, { ...live, text: live.text + event.text });
            changed();
          }
        }
      }
    }
  } finally {
    pending.delete(pendingKey);
    try {
      if (chatId) await onSettled();
    } finally {
      if (chatId) replies.delete(chatId);
      changed();
    }
  }
}
