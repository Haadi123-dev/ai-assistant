import { createServerFn } from "@tanstack/react-start";
import { ensureUserMiddleware } from "@every-app/sdk/tanstack-start";
import { waitUntil } from "cloudflare:workers";
import * as chats from "@/server/chats";
import { ensureMember } from "@/server/members";
import { listProjects } from "@/server/projects";
import { deleteFiles } from "@/server/storage";

// Each server function runs behind ensureUserMiddleware: `context.user` is
// the member the Gateway signed in, and every query takes their id.

/** The sidebar: the member's chats (all, or those matching a search) and projects. */
export const getSidebar = createServerFn()
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => chats.searchInput.parse(data ?? {}))
  .handler(async ({ data, context: { user } }) => {
    await ensureMember(user);
    const [chatList, projects] = await Promise.all([
      chats.listChats(user.id, data.query),
      listProjects(user.id),
    ]);
    return { chats: chatList, projects };
  });

export const searchChats = createServerFn()
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => chats.searchInput.parse(data))
  .handler(({ data, context: { user } }) => chats.listChats(user.id, data.query));

/** One chat with its messages; null when the member has no chat with the id. */
export const getChat = createServerFn()
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => chats.chatIdInput.parse(data))
  .handler(({ data, context: { user } }) => chats.getChat(user.id, data.chatId));

export const renameChat = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => chats.renameInput.parse(data))
  .handler(async ({ data, context: { user } }) => {
    const chat = await chats.renameChat(user.id, data);
    if (!chat) throw new Error("That chat no longer exists.");
    return chat;
  });

export const moveChat = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => chats.moveInput.parse(data))
  .handler(async ({ data, context: { user } }) => {
    if (!(await chats.moveChat(user.id, data))) {
      throw new Error("That chat or project no longer exists.");
    }
  });

export const deleteChat = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => chats.chatIdInput.parse(data))
  .handler(async ({ data, context: { user } }) => {
    const keys = await chats.deleteChat(user.id, data.chatId);
    if (!keys) throw new Error("That chat no longer exists.");
    waitUntil(deleteFiles(keys));
  });

/** Stops a reply that is still being written; what it wrote so far stays. */
export const stopReply = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => chats.stopInput.parse(data))
  .handler(async ({ data, context: { user } }) => {
    await chats.stopReply(user.id, data.messageId);
  });
