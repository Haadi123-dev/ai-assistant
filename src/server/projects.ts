import { and, asc, count, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { chats, projectFiles, projects } from "@/db/schema";
import { MAX_PROJECT_FILES } from "@/shared/files";
import { deleteChats, listProjectChats } from "./chats";

export const projectInput = z
  .object({
    name: z.string().trim().min(1, "Give the project a name").max(80),
    instructions: z.string().trim().max(4000),
  })
  .strict();
export const projectUpdateInput = projectInput.extend({ id: z.string().uuid() }).strict();
export const projectIdInput = z.object({ id: z.string().uuid() }).strict();
export const projectFileIdInput = z
  .object({ projectId: z.string().uuid(), fileId: z.string().uuid() })
  .strict();

const shown = { id: projects.id, name: projects.name, instructions: projects.instructions };

export function listProjects(userId: string) {
  return db
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(eq(projects.userId, userId))
    .orderBy(asc(projects.name), asc(projects.id));
}

export async function findProject(userId: string, projectId: string) {
  return (
    (await db
      .select(shown)
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
      .get()) ?? null
  );
}

/** A project with its files and chats, or null when the member has none with the id. */
export async function getProject(userId: string, projectId: string) {
  const project = await findProject(userId, projectId);
  if (!project) return null;
  const [files, projectChats] = await Promise.all([
    db
      .select({ id: projectFiles.id, name: projectFiles.name, size: projectFiles.size })
      .from(projectFiles)
      .where(and(eq(projectFiles.projectId, projectId), eq(projectFiles.userId, userId)))
      .orderBy(asc(projectFiles.name), asc(projectFiles.id)),
    listProjectChats(userId, projectId),
  ]);
  return { ...project, files, chats: projectChats };
}

export async function createProject(userId: string, input: z.infer<typeof projectInput>) {
  const now = Date.now();
  const [project] = await db
    .insert(projects)
    .values({ id: crypto.randomUUID(), userId, ...input, createdAt: now, updatedAt: now })
    .returning(shown);
  return project!;
}

export async function updateProject(
  userId: string,
  { id, ...input }: z.infer<typeof projectUpdateInput>,
) {
  const [project] = await db
    .update(projects)
    .set({ ...input, updatedAt: Date.now() })
    .where(and(eq(projects.id, id), eq(projects.userId, userId)))
    .returning(shown);
  return project ?? null;
}

/**
 * Deletes a project with its files and chats. Null when the member has none
 * with the id; else the attachment keys of its chats, to remove from R2.
 */
export async function deleteProject(userId: string, projectId: string): Promise<string[] | null> {
  const project = await findProject(userId, projectId);
  if (!project) return null;
  const chatIds = (
    await db
      .select({ id: chats.id })
      .from(chats)
      .where(and(eq(chats.projectId, projectId), eq(chats.userId, userId)))
  ).map((chat) => chat.id);
  const keys = await deleteChats(userId, chatIds);
  await db.batch([
    db
      .delete(projectFiles)
      .where(and(eq(projectFiles.projectId, projectId), eq(projectFiles.userId, userId))),
    db.delete(projects).where(and(eq(projects.id, projectId), eq(projects.userId, userId))),
  ]);
  return keys;
}

export class ProjectFileLimitError extends Error {}

/** Adds text files to a project the member owns; null when it isn't theirs. */
export async function addProjectFiles(
  userId: string,
  projectId: string,
  files: { name: string; size: number; content: string }[],
) {
  const project = await findProject(userId, projectId);
  if (!project) return null;
  const [existing] = await db
    .select({ n: count() })
    .from(projectFiles)
    .where(and(eq(projectFiles.projectId, projectId), eq(projectFiles.userId, userId)));
  if ((existing?.n ?? 0) + files.length > MAX_PROJECT_FILES) {
    throw new ProjectFileLimitError(`A project holds at most ${MAX_PROJECT_FILES} files.`);
  }
  if (files.length === 0) return [];
  const now = Date.now();
  return db
    .insert(projectFiles)
    .values(
      files.map((file) => ({
        id: crypto.randomUUID(),
        userId,
        projectId,
        ...file,
        createdAt: now,
      })),
    )
    .returning({ id: projectFiles.id, name: projectFiles.name, size: projectFiles.size });
}

export async function deleteProjectFile(
  userId: string,
  { projectId, fileId }: z.infer<typeof projectFileIdInput>,
) {
  const [file] = await db
    .delete(projectFiles)
    .where(
      and(
        eq(projectFiles.id, fileId),
        eq(projectFiles.projectId, projectId),
        eq(projectFiles.userId, userId),
      ),
    )
    .returning({ id: projectFiles.id });
  return file ?? null;
}

/** What a reply in the project is given: its instructions and the text of its files. */
export async function projectContext(userId: string, projectId: string) {
  const project = await findProject(userId, projectId);
  if (!project) return null;
  const files = await db
    .select({ name: projectFiles.name, content: projectFiles.content })
    .from(projectFiles)
    .where(and(eq(projectFiles.projectId, projectId), eq(projectFiles.userId, userId)))
    .orderBy(asc(projectFiles.name));
  return { name: project.name, instructions: project.instructions, files };
}

