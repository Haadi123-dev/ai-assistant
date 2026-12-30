// The app's tools for AI clients (Claude, Cursor, ...). The Gateway serves
// them at /mcp and calls each with the signed-in member; each reads only
// that member's own chats.
import { ToolError, defineTools } from "@every-app/sdk/server";
import { z } from "zod";
import * as chats from "@/server/chats";

export const tools = defineTools(
  {
    list_chats: {
      description:
        "List the member's chats, newest activity first. With a query, only chats whose title or messages contain it.",
      risk: "read",
      input: z.object({ query: z.string().max(200).optional() }).strict(),
      handler: ({ query }, { user }) => chats.listChats(user.id, query),
    },
    get_chat: {
      description: "Read one of the member's chats: its title and every message in order.",
      risk: "read",
      input: chats.chatIdInput,
      handler: async ({ chatId }, { user }) => {
        const chat = await chats.getChat(user.id, chatId);
        if (!chat) throw new ToolError("No chat with that id");
        return {
          title: chat.title,
          project: chat.project?.name ?? null,
          messages: chat.messages.map((m) => ({
            role: m.role,
            content: m.content,
            attachments: m.attachments.map((a) => a.name),
          })),
        };
      },
    },
  },
  {
    instructions: "Never guess chat ids: call list_chats first when an id isn't already known.",
  },
);
