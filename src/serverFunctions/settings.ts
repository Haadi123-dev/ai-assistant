import { createServerFn } from "@tanstack/react-start";
import { ensureUserMiddleware } from "@every-app/sdk/tanstack-start";
import * as members from "@/server/members";

export const getSettings = createServerFn()
  .middleware([ensureUserMiddleware])
  .handler(async ({ context: { user } }) => {
    await members.ensureMember(user);
    return members.getPersonalization(user.id);
  });

export const saveInstructions = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => members.instructionsInput.parse(data))
  .handler(async ({ data, context: { user } }) => {
    await members.ensureMember(user);
    await members.saveInstructions(user.id, data);
  });

export const setMemoryEnabled = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => members.memoryEnabledInput.parse(data))
  .handler(async ({ data, context: { user } }) => {
    await members.ensureMember(user);
    await members.setMemoryEnabled(user.id, data.enabled);
  });

export const addMemory = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => members.memoryInput.parse(data))
  .handler(({ data, context: { user } }) => members.addMemory(user.id, data.content));

export const updateMemory = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => members.memoryUpdateInput.parse(data))
  .handler(async ({ data, context: { user } }) => {
    const memory = await members.updateMemory(user.id, data);
    if (!memory) throw new Error("That memory no longer exists.");
    return memory;
  });

export const deleteMemory = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => members.memoryIdInput.parse(data))
  .handler(async ({ data, context: { user } }) => {
    await members.deleteMemory(user.id, data.id);
  });
