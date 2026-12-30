import { createFileRoute } from "@tanstack/react-router";
import { handleSend } from "@/server/turns";

// Private like every route: the Gateway admits members only.
export const Route = createFileRoute("/api/chats/send")({
  server: {
    handlers: {
      POST: ({ request }: { request: Request }) => handleSend(request),
    },
  },
});
