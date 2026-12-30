import { createFileRoute } from "@tanstack/react-router";
import { handleRegenerate } from "@/server/turns";

export const Route = createFileRoute("/api/chats/$chatId/regenerate")({
  server: {
    handlers: {
      POST: ({ request, params }: { request: Request; params: { chatId: string } }) =>
        handleRegenerate(request, params.chatId),
    },
  },
});
