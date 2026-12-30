import { defineEveryApp } from "@every-app/sdk";

// defineEveryApp types the manifest. The Gateway keeps it; the Worker gets
// the bindings it lists (env.DB, env.files), never the file.
export default defineEveryApp({
  id: "ai-assistant",
  name: "AI Assistant",
  description:
    "A private AI chat with saved history, projects, file attachments and personal instructions.",
  icon: "/icon.svg",
  access: "everyone",
  resources: {
    d1: ["DB"],
    // Files attached to messages.
    r2: ["files"],
  },
  // Every route needs a signed-in member: chats, projects and memories are
  // each member's own, so nothing is public.
  ai: {
    chat: { why: "Writes the replies in every chat." },
  },
});
