import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { members, memories } from "@/db/schema";

export const instructionsInput = z
  .object({
    aboutMe: z.string().trim().max(1500),
    responseStyle: z.string().trim().max(1500),
  })
  .strict();
export const memoryEnabledInput = z.object({ enabled: z.boolean() }).strict();
export const memoryInput = z
  .object({ content: z.string().trim().min(1, "Write something to remember").max(1000) })
  .strict();
export const memoryUpdateInput = memoryInput.extend({ id: z.string().uuid() }).strict();
export const memoryIdInput = z.object({ id: z.string().uuid() }).strict();

/** The member's own row, made on first sight; the email follows the identity. */
export async function ensureMember(user: { id: string; email: string }) {
  const now = Date.now();
  await db
    .insert(members)
    .values({ id: user.id, email: user.email, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: members.id, set: { email: user.email } });
}

interface Personalization {
  aboutMe: string;
  responseStyle: string;
  memoryEnabled: boolean;
  memories: { id: string; content: string }[];
}

export async function getPersonalization(userId: string): Promise<Personalization> {
  const [member, saved] = await Promise.all([
    db.select().from(members).where(eq(members.id, userId)).get(),
    listMemories(userId),
  ]);
  return {
    aboutMe: member?.aboutMe ?? "",
    responseStyle: member?.responseStyle ?? "",
    memoryEnabled: member?.memoryEnabled ?? true,
    memories: saved,
  };
}

export async function saveInstructions(
  userId: string,
  input: z.infer<typeof instructionsInput>,
) {
  await db
    .update(members)
    .set({ ...input, updatedAt: Date.now() })
    .where(eq(members.id, userId));
}

export async function setMemoryEnabled(userId: string, enabled: boolean) {
  await db
    .update(members)
    .set({ memoryEnabled: enabled, updatedAt: Date.now() })
    .where(eq(members.id, userId));
}

function listMemories(userId: string) {
  return db
    .select({ id: memories.id, content: memories.content })
    .from(memories)
    .where(eq(memories.userId, userId))
    .orderBy(asc(memories.createdAt), asc(memories.id));
}

export async function addMemory(userId: string, content: string) {
  const [memory] = await db
    .insert(memories)
    .values({ id: crypto.randomUUID(), userId, content, createdAt: Date.now() })
    .returning({ id: memories.id, content: memories.content });
  return memory!;
}

/** The changed memory, or null when this member has none with the id. */
export async function updateMemory(
  userId: string,
  { id, content }: z.infer<typeof memoryUpdateInput>,
) {
  const [memory] = await db
    .update(memories)
    .set({ content })
    .where(and(eq(memories.id, id), eq(memories.userId, userId)))
    .returning({ id: memories.id, content: memories.content });
  return memory ?? null;
}

export async function deleteMemory(userId: string, id: string) {
  const [memory] = await db
    .delete(memories)
    .where(and(eq(memories.id, id), eq(memories.userId, userId)))
    .returning({ id: memories.id });
  return memory ?? null;
}
