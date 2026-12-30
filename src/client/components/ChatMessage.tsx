import { BookmarkPlus, FileText, RotateCcw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { CopyButton } from "@/client/components/CopyButton";
import { Markdown } from "@/client/components/Markdown";
import { Alert, AlertAction, AlertDescription } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/client/components/ui/dialog";
import { Spinner } from "@/client/components/ui/spinner";
import { Textarea } from "@/client/components/ui/textarea";
import { addMemory } from "@/serverFunctions/settings";
import type { MessageView } from "@/server/chats";

export function ChatMessage({
  message,
  text,
  busy,
  canRegenerate,
  onRegenerate,
}: {
  message: MessageView;
  /** The text to show: the live text while the reply streams in. */
  text: string;
  /** A reply in the chat is being written. */
  busy: boolean;
  canRegenerate: boolean;
  onRegenerate: () => void;
}) {
  const [remembering, setRemembering] = useState(false);
  const streaming = message.status === "streaming";
  const isUser = message.role === "user";

  return (
    <article
      data-testid="message"
      data-role={message.role}
      data-status={message.status}
      className={isUser ? "flex flex-col items-end gap-2" : "group space-y-2"}
    >
      {message.attachments.length > 0 ? (
        <ul className="flex max-w-full flex-wrap justify-end gap-2">
          {message.attachments.map((file) => (
            <li key={file.id} data-testid="message-attachment">
              {file.kind === "image" ? (
                <a href={`/api/attachments/${file.id}`} target="_blank" rel="noreferrer">
                  <img
                    data-testid="message-attachment-image"
                    src={`/api/attachments/${file.id}`}
                    alt={file.name}
                    className="size-24 rounded-lg border border-border bg-muted object-cover"
                  />
                </a>
              ) : (
                <a
                  href={`/api/attachments/${file.id}`}
                  className="inline-flex max-w-56 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs hover:bg-muted"
                >
                  <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="truncate">{file.name}</span>
                </a>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {isUser ? (
        <div
          data-testid="message-content"
          className="max-w-[85%] rounded-2xl bg-muted px-4 py-2.5 break-words whitespace-pre-wrap"
        >
          {text}
        </div>
      ) : (
        <div className="flex items-start gap-2">
          <div data-testid="message-content" className="min-w-0 flex-1 break-words">
            {text ? <Markdown>{text}</Markdown> : null}
          </div>
          {streaming && !text ? <Spinner className="mt-1 text-muted-foreground" /> : null}
        </div>
      )}

      {message.status === "error" ? (
        <Alert variant="destructive" data-testid="reply-error">
          <AlertDescription>{message.error}</AlertDescription>
          <AlertAction>
            <Button size="sm" variant="outline" data-testid="reply-retry" disabled={busy} onClick={onRegenerate}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      ) : null}

      {!streaming && message.status !== "error" ? (
        <div className="flex items-center gap-0.5 text-muted-foreground">
          {message.status === "stopped" ? <span className="mr-2 text-xs">Stopped</span> : null}
          <CopyButton
            value={text}
            successMessage="Message copied"
            label="Copy message"
            size="icon-xs"
            variant="ghost"
            testId="message-copy"
          />
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Save to memory"
            data-testid="message-remember"
            onClick={() => setRemembering(true)}
          >
            <BookmarkPlus />
          </Button>
          {canRegenerate ? (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Regenerate"
              data-testid="message-regenerate"
              disabled={busy}
              onClick={onRegenerate}
            >
              <RotateCcw />
            </Button>
          ) : null}
        </div>
      ) : null}

      {remembering ? (
        <RememberDialog initial={text} onClose={() => setRemembering(false)} />
      ) : null}
    </article>
  );
}

function RememberDialog({ initial, onClose }: { initial: string; onClose: () => void }) {
  const [content, setContent] = useState(initial.slice(0, 1000));
  const [pending, setPending] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save to memory</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!content.trim()) return;
            setPending(true);
            try {
              await addMemory({ data: { content } });
              toast.success("Saved to memory");
              onClose();
            } catch {
              toast.error("Couldn't save that. Try again.");
            } finally {
              setPending(false);
            }
          }}
        >
          <Textarea
            data-testid="memory-dialog-input"
            aria-label="Memory"
            value={content}
            maxLength={1000}
            onChange={(event) => setContent(event.target.value)}
            className="max-h-60"
          />
          <DialogFooter>
            <Button type="submit" data-testid="memory-dialog-save" pending={pending} disabled={!content.trim()}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
