import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/client/components/ui/dialog";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { Textarea } from "@/client/components/ui/textarea";
import { createProject, updateProject } from "@/serverFunctions/projects";

/** Creates a project, or edits `project` when given. Render it only while open. */
export function ProjectDialog({
  project,
  onClose,
}: {
  project?: { id: string; name: string; instructions: string };
  onClose: () => void;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const [name, setName] = useState(project?.name ?? "");
  const [instructions, setInstructions] = useState(project?.instructions ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{project ? "Edit project" : "New project"}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!name.trim()) return;
            setPending(true);
            setError(null);
            try {
              if (project) {
                await updateProject({ data: { id: project.id, name, instructions } });
                await router.invalidate();
              } else {
                const created = await createProject({ data: { name, instructions } });
                await navigate({ to: "/projects/$projectId", params: { projectId: created.id } });
                await router.invalidate();
              }
              onClose();
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : "That didn't save. Try again.");
            } finally {
              setPending(false);
            }
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="project-name">Name</Label>
            <Input
              id="project-name"
              data-testid="project-name"
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="project-instructions">Instructions</Label>
            <Textarea
              id="project-instructions"
              data-testid="project-instructions"
              placeholder="How should replies in this project be written?"
              value={instructions}
              maxLength={4000}
              onChange={(event) => setInstructions(event.target.value)}
              className="max-h-72"
            />
          </div>
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button type="submit" data-testid="project-save" pending={pending} disabled={!name.trim()}>
              {project ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
