import { createServerFn } from "@tanstack/react-start";
import { ensureUserMiddleware } from "@every-app/sdk/tanstack-start";
import { waitUntil } from "cloudflare:workers";
import * as projects from "@/server/projects";
import { ensureMember } from "@/server/members";
import { deleteFiles } from "@/server/storage";

/** A project with its files and chats; null when the member has none with the id. */
export const getProject = createServerFn()
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => projects.projectIdInput.parse(data))
  .handler(({ data, context: { user } }) => projects.getProject(user.id, data.id));

export const createProject = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => projects.projectInput.parse(data))
  .handler(async ({ data, context: { user } }) => {
    await ensureMember(user);
    return projects.createProject(user.id, data);
  });

export const updateProject = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => projects.projectUpdateInput.parse(data))
  .handler(async ({ data, context: { user } }) => {
    const project = await projects.updateProject(user.id, data);
    if (!project) throw new Error("That project no longer exists.");
    return project;
  });

export const deleteProject = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => projects.projectIdInput.parse(data))
  .handler(async ({ data, context: { user } }) => {
    const keys = await projects.deleteProject(user.id, data.id);
    if (!keys) throw new Error("That project no longer exists.");
    waitUntil(deleteFiles(keys));
  });

export const deleteProjectFile = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => projects.projectFileIdInput.parse(data))
  .handler(async ({ data, context: { user } }) => {
    if (!(await projects.deleteProjectFile(user.id, data))) {
      throw new Error("That file no longer exists.");
    }
  });
