import { useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowUp, FileText, ImageIcon, Paperclip, Square, X } from "lucide-react";
import { useRef, useState } from "react";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { Textarea } from "@/client/components/ui/textarea";
import { useHydrated } from "@/client/hooks/useHydrated";
import { SendError, runTurn, useSendPending } from "@/client/lib/liveReply";
import {
  ACCEPT_ATTACHMENTS,
  MAX_FILES_PER_MESSAGE,
  classifyFile,
  fileProblem,
} from "@/shared/files";

/**
 * Where a message is written. Without `chatId` it starts a new chat (in
 * `projectId`, when given) and opens it once the message is saved.
 */
export function Composer({
  chatId,
  projectId,
  generating = false,
  onStop,
  autoFocus = false,
}: {
  chatId?: string;
  projectId?: string;
  generating?: boolean;
  onStop?: () => void;
  autoFocus?: boolean;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const pendingKey = chatId ?? `new:${projectId ?? ""}`;
  const sending = useSendPending(pendingKey);
  // Before the page is live, a typed message would be lost.
  const hydrated = useHydrated();
  const canSend = hydrated && text.trim().length > 0 && !sending && !generating;

  function addFiles(list: FileList | null) {
    const problems: string[] = [];
    const next = [...files];
    for (const file of Array.from(list ?? [])) {
      const problem = fileProblem(file);
      if (problem) problems.push(problem);
      else if (next.length >= MAX_FILES_PER_MESSAGE) {
        problems.push(`Attach at most ${MAX_FILES_PER_MESSAGE} files to a message.`);
        break;
      } else next.push(file);
    }
    setFiles(next);
    setFileError(problems.length ? problems.join(" ") : null);
  }

  async function send() {
    if (!canSend) return;
    setError(null);
    const form = new FormData();
    form.set("content", text);
    if (chatId) form.set("chatId", chatId);
    if (projectId) form.set("projectId", projectId);
    for (const file of files) form.append("files", file);
    try {
      await runTurn({
        url: "/api/chats/send",
        body: form,
        pendingKey,
        onStart: async (id) => {
          setText("");
          setFiles([]);
          setFileError(null);
          if (chatId) await router.invalidate();
          else await navigate({ to: "/c/$chatId", params: { chatId: id } });
        },
        onSettled: () => router.invalidate(),
      });
    } catch (cause) {
      setError(cause instanceof SendError ? cause.message : "That didn't send. Try again.");
    }
  }

  return (
    <div className="space-y-2">
      <form
        className="rounded-2xl border border-border bg-card p-2 shadow-xs focus-within:border-ring"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        {files.length > 0 ? (
          <ul className="flex flex-wrap gap-2 p-1">
            {files.map((file, index) => {
              const Icon = classifyFile(file.name)?.kind === "image" ? ImageIcon : FileText;
              return (
                <li
                  key={`${file.name}-${index}`}
                  data-testid="composer-attachment"
                  className="inline-flex max-w-56 items-center gap-1.5 rounded-lg border border-border bg-muted py-1 pr-1 pl-2 text-xs"
                >
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="truncate">{file.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => setFiles(files.filter((_, i) => i !== index))}
                  >
                    <X />
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : null}
        <Textarea
          data-testid="composer-input"
          aria-label="Message"
          placeholder="Write a message"
          value={text}
          readOnly={!hydrated}
          autoFocus={autoFocus}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
          className="max-h-60 min-h-12 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        <div className="flex items-center justify-between gap-2 px-1">
          <input
            ref={input}
            type="file"
            multiple
            hidden
            accept={ACCEPT_ATTACHMENTS}
            data-testid="composer-file-input"
            onChange={(event) => {
              addFiles(event.target.files);
              event.target.value = "";
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Attach files"
            onClick={() => input.current?.click()}
          >
            <Paperclip />
          </Button>
          {generating ? (
            <Button
              type="button"
              size="icon-sm"
              aria-label="Stop"
              data-testid="composer-stop"
              onClick={onStop}
            >
              <Square className="fill-current" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon-sm"
              aria-label="Send"
              data-testid="composer-send"
              disabled={!canSend}
              pending={sending}
            >
              {sending ? null : <ArrowUp />}
            </Button>
          )}
        </div>
      </form>
      {fileError ? (
        <p data-testid="composer-file-error" className="px-2 text-sm text-destructive">
          {fileError}
        </p>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
