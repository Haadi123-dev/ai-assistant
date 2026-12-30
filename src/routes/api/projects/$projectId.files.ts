import { createFileRoute } from "@tanstack/react-router";
import { handleProjectUpload } from "@/server/uploads";

export const Route = createFileRoute("/api/projects/$projectId/files")({
  server: {
    handlers: {
      POST: ({ request, params }: { request: Request; params: { projectId: string } }) =>
        handleProjectUpload(request, params.projectId),
    },
  },
});
