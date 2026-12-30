import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  attachments,
  chats,
  messages,
  projects,
  type MessageStatus,
} from "@/db/schema";

export const chatIdInput = z.object({ chatId: z.string().uuid() }).strict();
export const searchInput = z
  .object({ query: z.string().max(200).optional() })
  .strict();
export const renameInput = z
  .object({
    chatId: z.string().uuid(),
    title: z.string().trim().min(1, "Give the chat a name").max(120),
  })
  .strict();
export const moveInput = z
  .object({ chatId: z.string().uuid(), projectId: z.string().uuid().nullable() })
  .strict();
export const stopInput = z.object({ messageId: z.string().uuid() }).strict();

/** A reply still marked as generating after this long was cut off. */
const STALE_STREAM_MS = 3 * 60 * 1000;

const TITLE_LENGTH = 50;

/** A short title from the first message: its first line, cut at a word. */
export function titleFrom(text: string): string {
  const line = text.trim().split("\n")[0]!.replace(/\s+/g, " ").trim();
  if (line.length <= TITLE_LENGTH) return line || "New chat";
  const cut = line.slice(0, TITLE_LENGTH);
  const space = cut.lastIndexOf(" ");
  return `${(space > 20 ? cut.slice(0, space) : cut).replace(/[\s,.;:!?-]+$/, "")}…`;
}

export interface ChatSummary {
  id: string;
  title: string;
  projectId: string | null;
  updatedAt: number;
}

const summary = {
  id: chats.id,
  title: chats.title,
  projectId: chats.projectId,
  updatedAt: chats.updatedAt,
};

function pattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** The member's chats, newest activity first; with a query, those whose title or messages match. */
export function listChats(userId: string, query?: string): Promise<ChatSummary[]> {
  const term = query?.trim();
  const mine = eq(chats.userId, userId);
  if (!term) {
    return db.select(summary).from(chats).where(mine).orderBy(desc(chats.updatedAt));
  }
  const match = pattern(term);
  const inMessages = db
    .select({ chatId: messages.chatId })
    .from(messages)
    .where(
      and(
        eq(messages.userId, userId),
        sql`${messages.content} LIKE ${match} ESCAPE '\\'`,
      ),
    );
  return db
    .select(summary)
    .from(chats)
    .where(
      and(
        mine,
        or(sql`${chats.title} LIKE ${match} ESCAPE '\\'`, inArray(chats.id, inMessages)),
      ),
    )
    .orderBy(desc(chats.updatedAt))
    .limit(100);
}

export function listProjectChats(userId: string, projectId: string) {
  return db
    .select(summary)
    .from(chats)
    .where(and(eq(chats.userId, userId), eq(chats.projectId, projectId)))
    .orderBy(desc(chats.updatedAt));
}

export async function findChat(userId: string, chatId: string) {
  return (
    (await db
      .select()
      .from(chats)
      .where(and(eq(chats.id, chatId), eq(chats.userId, userId)))
      .get()) ?? null
  );
}

export interface AttachmentView {
  id: string;
  name: string;
  kind: "image" | "text";
  size: number;
}

export interface MessageView {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: MessageStatus;
  error: string | null;
  attachments: AttachmentView[];
}

/** Messages of a chat the member owns, oldest first, with their attachments. */
async function listMessages(userId: string, chatId: string): Promise<MessageView[]> {
  const [rows, files] = await Promise.all([
    db
      .select({
        id: messages.id,
        role: messages.role,
        content: messages.content,
        status: messages.status,
        error: messages.error,
        updatedAt: messages.updatedAt,
      })
      .from(messages)
      .where(and(eq(messages.chatId, chatId), eq(messages.userId, userId)))
      .orderBy(asc(messages.createdAt), asc(messages.id)),
    db
      .select({
        id: attachments.id,
        messageId: attachments.messageId,
        name: attachments.name,
        kind: attachments.kind,
        size: attachments.size,
      })
      .from(attachments)
      .where(and(eq(attachments.chatId, chatId), eq(attachments.userId, userId)))
      .orderBy(asc(attachments.createdAt), asc(attachments.name)),
  ]);
  const stale = Date.now() - STALE_STREAM_MS;
  return rows.map(({ updatedAt, ...row }) => ({
    ...row,
    // A reply whose generator died never finishes: show it as stopped.
    status: row.status === "streaming" && updatedAt < stale ? "stopped" : row.status,
    attachments: files
      .filter((file) => file.messageId === row.id)
      .map(({ messageId: _, ...file }) => file),
  }));
}

/** A chat with its project and messages, or null when the member has none with the id. */
export async function getChat(userId: string, chatId: string) {
  const chat = await findChat(userId, chatId);
  if (!chat) return null;
  const [project, list] = await Promise.all([
    chat.projectId
      ? db
          .select({ id: projects.id, name: projects.name })
          .from(projects)
          .where(and(eq(projects.id, chat.projectId), eq(projects.userId, userId)))
          .get()
      : undefined,
    listMessages(userId, chatId),
  ]);
  return {
    id: chat.id,
    title: chat.title,
    project: project ?? null,
    messages: list,
  };
}

export async function renameChat(userId: string, { chatId, title }: z.infer<typeof renameInput>) {
  const [chat] = await db
    .update(chats)
    .set({ title })
    .where(and(eq(chats.id, chatId), eq(chats.userId, userId)))
    .returning(summary);
  return chat ?? null;
}

/** Moves a chat into one of the member's projects, or out with null. False when either isn't theirs. */
export async function moveChat(
  userId: string,
  { chatId, projectId }: z.infer<typeof moveInput>,
): Promise<boolean> {
  if (projectId) {
    const project = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
      .get();
    if (!project) return false;
  }
  const [chat] = await db
    .update(chats)
    .set({ projectId })
    .where(and(eq(chats.id, chatId), eq(chats.userId, userId)))
    .returning({ id: chats.id });
  return Boolean(chat);
}

/**
 * Deletes chats of the member with their messages and attachment rows, in
 * one batch. Returns the storage keys of the attachments, for the caller
 * to remove from R2.
 */
export async function deleteChats(userId: string, chatIds: string[]): Promise<string[]> {
  if (chatIds.length === 0) return [];
  const keys = await db
    .select({ key: attachments.key })
    .from(attachments)
    .where(and(inArray(attachments.chatId, chatIds), eq(attachments.userId, userId)));
  await db.batch([
    db
      .delete(attachments)
      .where(and(inArray(attachments.chatId, chatIds), eq(attachments.userId, userId))),
    db
      .delete(messages)
      .where(and(inArray(messages.chatId, chatIds), eq(messages.userId, userId))),
    db.delete(chats).where(and(inArray(chats.id, chatIds), eq(chats.userId, userId))),
  ]);
  return keys.map((row) => row.key);
}

/** Null when the member has no chat with the id; else the attachment keys to remove. */
export async function deleteChat(userId: string, chatId: string): Promise<string[] | null> {
  const chat = await findChat(userId, chatId);
  if (!chat) return null;
  return deleteChats(userId, [chatId]);
}

/** Marks a reply that is still generating as stopped; the generator saves its text. */
export async function stopReply(userId: string, messageId: string): Promise<boolean> {
  const [row] = await db
    .update(messages)
    .set({ status: "stopped", updatedAt: Date.now() })
    .where(
      and(
        eq(messages.id, messageId),
        eq(messages.userId, userId),
        eq(messages.status, "streaming"),
      ),
    )
    .returning({ id: messages.id });
  return Boolean(row);
}

/** Whether a reply in the chat is still generating. */
export async function isGenerating(userId: string, chatId: string): Promise<boolean> {
  const row = await db
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.chatId, chatId),
        eq(messages.userId, userId),
        eq(messages.status, "streaming"),
        sql`${messages.updatedAt} > ${Date.now() - STALE_STREAM_MS}`,
      ),
    )
    .get();
  return Boolean(row);
}
