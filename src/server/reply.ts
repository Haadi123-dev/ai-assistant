import { env, waitUntil } from "cloudflare:workers";
import {
  aiBaseUrl,
  createGatewayFetch,
  gatewayRefusal,
  refusalFromError,
} from "@every-app/sdk/server";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { attachments, chats, messages } from "@/db/schema";
import { getPersonalization } from "./members";
import { projectContext } from "./projects";
import { buildMessages, readTextDeltas, type HistoryMessage } from "./prompt";
import { dataUrl, getFile } from "./storage";

/** How often a reply being written is saved, and checked for a stop. */
const SAVE_EVERY_MS = 400;

const NOT_SET_UP = new Set([
  "ai_default_not_configured",
  "ai_provider_not_configured",
  "integration_not_configured",
]);

type ReplyEvent =
  | { type: "start"; chatId: string; userMessageId: string | null; assistantMessageId: string; attachments: { id: string; name: string; kind: string }[] }
  | { type: "delta"; text: string }
  | { type: "done"; status: "done" | "stopped" }
  | { type: "error"; message: string };

/** The conversation before the reply, with each attachment read back for the model. */
async function history(userId: string, chatId: string, before: string): Promise<HistoryMessage[]> {
  const rows = await db
    .select({ id: messages.id, role: messages.role, content: messages.content, status: messages.status })
    .from(messages)
    .where(and(eq(messages.chatId, chatId), eq(messages.userId, userId)))
    .orderBy(asc(messages.createdAt), asc(messages.id));
  const kept = rows.filter(
    (row) => row.id !== before && (row.role === "user" || row.status === "done" || row.status === "stopped"),
  );
  const ids = kept.filter((row) => row.role === "user").map((row) => row.id);
  const files = ids.length
    ? await db
        .select()
        .from(attachments)
        .where(and(inArray(attachments.messageId, ids), eq(attachments.userId, userId)))
        .orderBy(asc(attachments.createdAt), asc(attachments.name))
    : [];
  const loaded = await Promise.all(
    files.map(async (file) => {
      const object = await getFile(file.key);
      if (!object) return { messageId: file.messageId, name: file.name, kind: file.kind, text: "" };
      const bytes = await object.arrayBuffer();
      return file.kind === "image"
        ? { messageId: file.messageId, name: file.name, kind: file.kind, dataUrl: dataUrl(bytes, file.contentType) }
        : { messageId: file.messageId, name: file.name, kind: file.kind, text: new TextDecoder().decode(bytes) };
    }),
  );
  return kept.map((row) => ({
    role: row.role,
    content: row.content,
    files: loaded
      .filter((file) => file.messageId === row.id)
      .map(({ messageId: _, ...file }) => file),
  }));
}

async function finish(
  userId: string,
  messageId: string,
  change: { content?: string; status?: "done" | "error"; error?: string },
) {
  const now = Date.now();
  if (change.status) {
    // A reply stopped meanwhile stays stopped.
    await db
      .update(messages)
      .set({ ...change, updatedAt: now })
      .where(and(eq(messages.id, messageId), eq(messages.userId, userId), eq(messages.status, "streaming")));
  }
  if (change.content !== undefined) {
    await db
      .update(messages)
      .set({ content: change.content })
      .where(and(eq(messages.id, messageId), eq(messages.userId, userId)));
  }
  const row = await db
    .select({ status: messages.status, chatId: messages.chatId })
    .from(messages)
    .where(eq(messages.id, messageId))
    .get();
  if (row) {
    await db.update(chats).set({ updatedAt: now }).where(and(eq(chats.id, row.chatId), eq(chats.userId, userId)));
  }
  return row?.status ?? "error";
}

function failureMessage(code: string | null, setup: string | null, status?: number): string {
  if (code && NOT_SET_UP.has(code)) {
    return ["No AI model is set up for this workspace yet.", setup].filter(Boolean).join(" ");
  }
  if (status === 429) return "The AI model is busy or over its limit. Try again in a moment.";
  return "The AI model didn't answer. Try again.";
}

/**
 * Generates the reply for a placeholder assistant message and streams it as
 * server-sent events, one JSON object each. The text is saved as it arrives, so a stop
 * (which flips the row's status) or a closed page keeps what was written.
 */
export async function streamReply(input: {
  userId: string;
  chatId: string;
  projectId: string | null;
  assistantMessageId: string;
  start: Extract<ReplyEvent, { type: "start" }>;
}): Promise<Response> {
  const { userId, chatId, projectId, assistantMessageId } = input;
  const encoder = new TextEncoder();
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  let open = true;
  const send = async (event: ReplyEvent) => {
    if (!open) return;
    try {
      await writer.write(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
    } catch {
      open = false; // The page went away; the reply is still saved.
    }
  };

  const work = (async () => {
    await send(input.start);
    try {
      const [personal, project, past] = await Promise.all([
        getPersonalization(userId),
        projectId ? projectContext(userId, projectId) : null,
        history(userId, chatId, assistantMessageId),
      ]);
      const body = {
        model: "default",
        stream: true,
        messages: buildMessages(
          {
            aboutMe: personal.aboutMe,
            responseStyle: personal.responseStyle,
            memories: personal.memoryEnabled ? personal.memories.map((m) => m.content) : [],
            project,
          },
          past,
        ),
      };
      let response: Response;
      try {
        response = await createGatewayFetch({ env })(`${aiBaseUrl()}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      } catch (error) {
        const refusal = refusalFromError(error);
        if (!refusal) throw error;
        const message = failureMessage(refusal.code, refusal.setup);
        await finish(userId, assistantMessageId, { status: "error", error: message });
        await send({ type: "error", message });
        return;
      }
      if (!response.ok || !response.body) {
        const refusal = await gatewayRefusal(response);
        if (!refusal) await response.body?.cancel();
        const message = failureMessage(refusal?.code ?? null, refusal?.setup ?? null, response.status);
        await finish(userId, assistantMessageId, { status: "error", error: message });
        await send({ type: "error", message });
        return;
      }

      let text = "";
      let saved = 0;
      let stopped = false;
      const deltas = readTextDeltas(response.body);
      try {
        for await (const piece of deltas) {
          text += piece;
          await send({ type: "delta", text: piece });
          if (Date.now() - saved >= SAVE_EVERY_MS) {
            saved = Date.now();
            const [still] = await db
              .update(messages)
              .set({ content: text, updatedAt: saved })
              .where(and(eq(messages.id, assistantMessageId), eq(messages.status, "streaming")))
              .returning({ id: messages.id });
            if (!still) {
              stopped = true;
              break;
            }
          }
        }
      } catch {
        const message = "The reply was cut off. Try again.";
        await finish(userId, assistantMessageId, { content: text, status: "error", error: message });
        await send({ type: "error", message });
        return;
      }
      if (stopped) await deltas.return(undefined);
      const status = await finish(userId, assistantMessageId, {
        content: text,
        ...(stopped ? {} : { status: "done" as const }),
      });
      await send({ type: "done", status: status === "stopped" ? "stopped" : "done" });
    } catch (error) {
      console.error("reply failed", error);
      const message = "Something went wrong writing the reply. Try again.";
      await finish(userId, assistantMessageId, { status: "error", error: message }).catch(() => {});
      await send({ type: "error", message });
    } finally {
      if (open) await writer.close().catch(() => {});
    }
  })();
  waitUntil(work);

  return new Response(readable, {
    headers: {
      // Server-sent events: passed on as they come, never compressed whole.
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
