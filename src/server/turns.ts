import { env } from "cloudflare:workers";
import { getEveryAppUser, type EveryAppUser } from "@every-app/sdk/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { attachments, chats, messages } from "@/db/schema";
import { MAX_FILES_PER_MESSAGE, classifyFile, fileProblem } from "@/shared/files";
import { findChat, isGenerating, titleFrom } from "./chats";
import { ensureMember } from "./members";
import { findProject } from "./projects";
import { streamReply } from "./reply";
import { attachmentKey, deleteFiles, putFile } from "./storage";

const MAX_MESSAGE_LENGTH = 32_000;

const fail = (status: number, error: string) => Response.json({ error }, { status });

async function caller(request: Request): Promise<EveryAppUser | null> {
  return getEveryAppUser(request, env);
}

const sendFields = z.object({
  content: z.string(),
  chatId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
});

/** POST /api/chats/send: a message (with files) into a new or existing chat, then the streamed reply. */
export async function handleSend(request: Request): Promise<Response> {
  const user = await caller(request);
  if (!user) return fail(401, "Sign in first.");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail(400, "Send the message as a form.");
  }
  const parsed = sendFields.safeParse({
    content: form.get("content") ?? "",
    chatId: form.get("chatId") || undefined,
    projectId: form.get("projectId") || undefined,
  });
  if (!parsed.success) return fail(400, "That message isn't valid.");
  const content = parsed.data.content.trim();
  if (!content) return fail(400, "Write a message first.");
  if (content.length > MAX_MESSAGE_LENGTH) return fail(400, "That message is too long.");
  const files = form.getAll("files").filter((value): value is File => value instanceof File);
  if (files.length > MAX_FILES_PER_MESSAGE) {
    return fail(400, `Attach at most ${MAX_FILES_PER_MESSAGE} files to a message.`);
  }
  for (const file of files) {
    const problem = fileProblem(file);
    if (problem) return fail(400, problem);
  }

  let chatId = parsed.data.chatId;
  let projectId: string | null = null;
  if (chatId) {
    const chat = await findChat(user.id, chatId);
    if (!chat) return fail(404, "No such chat.");
    if (await isGenerating(user.id, chatId)) return fail(409, "Wait for the reply to finish.");
    projectId = chat.projectId;
  } else if (parsed.data.projectId) {
    const project = await findProject(user.id, parsed.data.projectId);
    if (!project) return fail(404, "No such project.");
    projectId = project.id;
  }
  await ensureMember(user);

  const isNew = !chatId;
  chatId ??= crypto.randomUUID();
  const now = Date.now();
  const userMessageId = crypto.randomUUID();
  const assistantMessageId = crypto.randomUUID();
  const stored = files.map((file) => {
    const id = crypto.randomUUID();
    const type = classifyFile(file.name)!;
    return { id, file, ...type, key: attachmentKey(user.id, chatId, id) };
  });
  await Promise.all(
    stored.map(async (item) => putFile(item.key, await item.file.arrayBuffer(), item.contentType)),
  );
  try {
    await db.batch([
      isNew
        ? db.insert(chats).values({ id: chatId, userId: user.id, projectId, title: titleFrom(content), createdAt: now, updatedAt: now })
        : db.update(chats).set({ updatedAt: now }).where(and(eq(chats.id, chatId), eq(chats.userId, user.id))),
      db.insert(messages).values([
        { id: userMessageId, userId: user.id, chatId, role: "user", content, status: "done", createdAt: now, updatedAt: now },
        { id: assistantMessageId, userId: user.id, chatId, role: "assistant", content: "", status: "streaming", createdAt: now + 1, updatedAt: now },
      ]),
      ...stored.map((item) =>
        db.insert(attachments).values({
          id: item.id,
          userId: user.id,
          chatId: chatId!,
          messageId: userMessageId,
          name: item.file.name.slice(0, 200),
          contentType: item.contentType,
          kind: item.kind,
          size: item.file.size,
          key: item.key,
          createdAt: now,
        }),
      ),
    ]);
  } catch (error) {
    await deleteFiles(stored.map((item) => item.key));
    throw error;
  }

  return streamReply({
    userId: user.id,
    chatId,
    projectId,
    assistantMessageId,
    start: {
      type: "start",
      chatId,
      userMessageId,
      assistantMessageId,
      attachments: stored.map((item) => ({ id: item.id, name: item.file.name, kind: item.kind })),
    },
  });
}

/** POST /api/chats/:chatId/regenerate: replace the last reply (or retry a failed one). */
export async function handleRegenerate(request: Request, chatId: string): Promise<Response> {
  const user = await caller(request);
  if (!user) return fail(401, "Sign in first.");
  if (!z.string().uuid().safeParse(chatId).success) return fail(404, "No such chat.");
  const chat = await findChat(user.id, chatId);
  if (!chat) return fail(404, "No such chat.");
  if (await isGenerating(user.id, chatId)) return fail(409, "Wait for the reply to finish.");
  const last = await db
    .select({ id: messages.id, role: messages.role })
    .from(messages)
    .where(and(eq(messages.chatId, chatId), eq(messages.userId, user.id)))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .get();
  if (!last) return fail(400, "There is nothing to answer yet.");
  await ensureMember(user);
  const now = Date.now();
  const assistantMessageId = crypto.randomUUID();
  const replaceLast = db
    .delete(messages)
    .where(and(eq(messages.id, last.id), eq(messages.userId, user.id), eq(messages.role, "assistant")));
  await db.batch([
    replaceLast,
    db.insert(messages).values({
      id: assistantMessageId,
      userId: user.id,
      chatId,
      role: "assistant",
      content: "",
      status: "streaming",
      createdAt: now,
      updatedAt: now,
    }),
    db.update(chats).set({ updatedAt: now }).where(and(eq(chats.id, chatId), eq(chats.userId, user.id))),
  ]);
  return streamReply({
    userId: user.id,
    chatId,
    projectId: chat.projectId,
    assistantMessageId,
    start: { type: "start", chatId, userMessageId: null, assistantMessageId, attachments: [] },
  });
}
