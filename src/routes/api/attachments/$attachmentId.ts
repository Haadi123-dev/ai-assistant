import { createFileRoute } from "@tanstack/react-router";
import { handleAttachment } from "@/server/uploads";

export const Route = createFileRoute("/api/attachments/$attachmentId")({
  server: {
    handlers: {
      GET: ({ request, params }: { request: Request; params: { attachmentId: string } }) =>
        handleAttachment(request, params.attachmentId),
    },
  },
});
