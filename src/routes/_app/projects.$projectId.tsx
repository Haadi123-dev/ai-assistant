import { Link, createFileRoute, notFound, useNavigate, useRouter } from "@tanstack/react-router";
import { FileText, MessageSquare, Pencil, Trash2, Upload } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Composer } from "@/client/components/Composer";
import { ConfirmDialog } from "@/client/components/ConfirmDialog";
import { NotFoundPage } from "@/client/components/NotFoundPage";
import { PageHeader } from "@/client/components/PageHeader";
import { ProjectDialog } from "@/client/components/ProjectDialog";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { deleteProject, deleteProjectFile, getProject } from "@/serverFunctions/projects";
import { APP_NAME } from "@/shared/app";
import { ACCEPT_PROJECT_FILES, fileProblem } from "@/shared/files";

export const Route = createFileRoute("/_app/projects/$projectId")({
  loader: async ({ params }) => {
    const project = await getProject({ data: { id: params.projectId } }).catch(() => null);
    if (!project) throw notFound();
    return project;
  },
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData ? `${loaderData.name} · ${APP_NAME}` : APP_NAME }],
  }),
  notFoundComponent: () => <NotFoundPage title="Project not found" />,
  component: ProjectPage,
});

function ProjectPage() {
  const project = Route.useLoaderData();
  const router = useRouter();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function upload(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (files.length === 0) return;
    const problems = files.map((file) => fileProblem(file, { textOnly: true })).filter(Boolean);
    if (problems.length) {
      setUploadError(problems.join(" "));
      return;
    }
    setUploadError(null);
    setUploading(true);
    const form = new FormData();
    for (const file of files) form.append("files", file);
    try {
      const response = await fetch(`/api/projects/${project.id}/files`, { method: "POST", body: form });
      if (!response.ok) {
        const answer = (await response.json().catch(() => null)) as { error?: string } | null;
        setUploadError(answer?.error ?? "That didn't upload. Try again.");
      }
      await router.invalidate();
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <PageHeader
        title={<span data-testid="project-title">{project.name}</span>}
        actions={
          <>
            <Button variant="outline" size="sm" data-testid="project-edit" onClick={() => setEditing(true)}>
              <Pencil data-icon="inline-start" />
              Edit
            </Button>
            <Button variant="outline" size="sm" data-testid="project-delete" onClick={() => setDeleting(true)}>
              <Trash2 data-icon="inline-start" />
              Delete
            </Button>
          </>
        }
      />

      {project.instructions ? (
        <p
          data-testid="project-instructions-text"
          className="rounded-xl border border-border bg-card px-5 py-4 text-sm whitespace-pre-wrap"
        >
          {project.instructions}
        </p>
      ) : null}

      <Composer projectId={project.id} />

      <Section title="Chats">
        {project.chats.length === 0 ? (
          <p className="text-sm text-muted-foreground">No chats in this project yet. Start one above.</p>
        ) : (
          <ul className={PANEL}>
            {project.chats.map((chat) => (
              <li key={chat.id}>
                <Link
                  to="/c/$chatId"
                  params={{ chatId: chat.id }}
                  data-testid="project-chat"
                  className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-muted"
                >
                  <MessageSquare className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {new Date(chat.updatedAt).toLocaleDateString()}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="Files"
        action={
          <>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              accept={ACCEPT_PROJECT_FILES}
              data-testid="project-file-input"
              onChange={(event) => {
                void upload(event.target.files);
                event.target.value = "";
              }}
            />
            <Button variant="outline" size="sm" pending={uploading} onClick={() => input.current?.click()}>
              {uploading ? null : <Upload data-icon="inline-start" />}
              Add files
            </Button>
          </>
        }
      >
        {uploadError ? (
          <Alert variant="destructive">
            <AlertDescription>{uploadError}</AlertDescription>
          </Alert>
        ) : null}
        {project.files.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No files yet. Every chat in this project reads the text of its files.
          </p>
        ) : (
          <ul className={PANEL}>
            {project.files.map((file) => (
              <li key={file.id} data-testid="project-file" className="flex items-center gap-3 py-2 pr-2 pl-5 text-sm">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{formatSize(file.size)}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${file.name}`}
                  data-testid="project-file-delete"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={async () => {
                    try {
                      await deleteProjectFile({ data: { projectId: project.id, fileId: file.id } });
                      await router.invalidate();
                    } catch {
                      toast.error("That didn't work. Try again.");
                    }
                  }}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {editing ? <ProjectDialog project={project} onClose={() => setEditing(false)} /> : null}
      {deleting ? (
        <ConfirmDialog
          title="Delete this project?"
          confirmLabel="Delete"
          destructive
          pending={deletePending}
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            setDeletePending(true);
            try {
              await deleteProject({ data: { id: project.id } });
              await navigate({ to: "/" });
              await router.invalidate();
            } catch {
              toast.error("That didn't work. Try again.");
              setDeletePending(false);
              setDeleting(false);
            }
          }}
        >
          {project.chats.length === 1
            ? "Its chat and files are deleted too."
            : project.chats.length > 1
              ? `Its ${project.chats.length} chats and files are deleted too.`
              : "Its files are deleted too."}
        </ConfirmDialog>
      ) : null}
    </>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const PANEL =
  "divide-y divide-border overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-xs";
