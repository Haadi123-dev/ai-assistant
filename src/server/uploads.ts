import { env } from "cloudflare:workers";
import { getEveryAppUser } from "@every-app/sdk/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { attachments } from "@/db/schema";
import { fileProblem } from "@/shared/files";
import { ProjectFileLimitError, addProjectFiles } from "./projects";
import { ensureMember } from "./members";
import { getFile } from "./storage";

const fail = (status: number, error: string) => Response.json({ error }, { status });
const uuid = z.string().uuid();

/** GET /api/attachments/:id: the file, for the member whose chat it is in. */
export async function handleAttachment(request: Request, attachmentId: string): Promise<Response> {
  const user = await getEveryAppUser(request, env);
  if (!user) return fail(401, "Sign in first.");
  if (!uuid.safeParse(attachmentId).success) return fail(404, "Not found.");
  const row = await db
    .select()
    .from(attachments)
    .where(and(eq(attachments.id, attachmentId), eq(attachments.userId, user.id)))
    .get();
  const object = row ? await getFile(row.key) : null;
  if (!row || !object) return fail(404, "Not found.");
  const safeName = row.name.replace(/["\\\r\n]/g, "_");
  return new Response(object.body, {
    headers: {
      "content-type": row.contentType,
      "content-length": String(row.size),
      "content-disposition": `${row.kind === "image" ? "inline" : "attachment"}; filename="${safeName}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=3600",
    },
  });
}

/** POST /api/projects/:id/files: text files the project's chats read. */
export async function handleProjectUpload(request: Request, projectId: string): Promise<Response> {
  const user = await getEveryAppUser(request, env);
  if (!user) return fail(401, "Sign in first.");
  if (!uuid.safeParse(projectId).success) return fail(404, "No such project.");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail(400, "Send the files as a form.");
  }
  const files = form.getAll("files").filter((value): value is File => value instanceof File);
  for (const file of files) {
    const problem = fileProblem(file, { textOnly: true });
    if (problem) return fail(400, problem);
  }
  const prepared = await Promise.all(
    files.map(async (file) => ({
      name: file.name.slice(0, 200),
      size: file.size,
      content: await file.text(),
    })),
  );
  await ensureMember(user);
  try {
    const added = await addProjectFiles(user.id, projectId, prepared);
    if (!added) return fail(404, "No such project.");
    return Response.json({ files: added }, { status: 201 });
  } catch (error) {
    if (error instanceof ProjectFileLimitError) return fail(400, error.message);
    throw error;
  }
}
