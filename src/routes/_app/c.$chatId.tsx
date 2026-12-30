import {
  Link,
  createFileRoute,
  getRouteApi,
  notFound,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { MoreHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ChatMessage } from "@/client/components/ChatMessage";
import { Composer } from "@/client/components/Composer";
import { ConfirmDialog } from "@/client/components/ConfirmDialog";
import { PageHeader } from "@/client/components/PageHeader";
import { Button } from "@/client/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/client/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { Input } from "@/client/components/ui/input";
import { runTurn, SendError, useLiveReply, useSendPending } from "@/client/lib/liveReply";
import { deleteChat, getChat, moveChat, renameChat, stopReply } from "@/serverFunctions/chats";
import { NotFoundPage } from "@/client/components/NotFoundPage";
import { APP_NAME } from "@/shared/app";

const appRoute = getRouteApi("/_app");

export const Route = createFileRoute("/_app/c/$chatId")({
  loader: async ({ params }) => {
    const chat = await getChat({ data: { chatId: params.chatId } }).catch(() => null);
    if (!chat) throw notFound();
    return chat;
  },
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData ? `${loaderData.title} · ${APP_NAME}` : APP_NAME }],
  }),
  notFoundComponent: () => <NotFoundPage title="Chat not found" />,
  component: ChatPage,
});

function ChatPage() {
  const chat = Route.useLoaderData();
  const router = useRouter();
  const navigate = useNavigate();
  const live = useLiveReply(chat.id);
  const sending = useSendPending(chat.id);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const sidebarProjects = appRoute.useLoaderData({ select: (data) => data.projects });

  const streamingMessage = chat.messages.find((m) => m.status === "streaming");
  const generating = Boolean(streamingMessage) || Boolean(live) || sending;
  const lastAssistant = [...chat.messages].reverse().find((m) => m.role === "assistant");
  const lastMessage = chat.messages.at(-1);

  // A reply written while this page wasn't following it: look again shortly.
  useEffect(() => {
    if (!streamingMessage || live || sending) return;
    const timer = setTimeout(() => void router.invalidate(), 1500);
    return () => clearTimeout(timer);
  }, [streamingMessage, live, sending, router, chat]);

  // Keep the newest text in view.
  const list = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const shownChat = useRef(chat.id);
  useEffect(() => {
    if (shownChat.current !== chat.id) {
      shownChat.current = chat.id;
      pinned.current = true;
    }
    const root = list.current?.closest("[data-scroll-root]");
    if (root && pinned.current) root.scrollTo({ top: root.scrollHeight });
  }, [chat.id, chat.messages.length, live?.text.length]);
  // Stay at the bottom when the window changes size, unless scrolled up.
  useEffect(() => {
    const root = list.current?.closest("[data-scroll-root]");
    if (!root) return;
    const onScroll = () => {
      pinned.current = root.scrollHeight - root.scrollTop - root.clientHeight < 80;
    };
    const observer = new ResizeObserver(() => {
      if (pinned.current) root.scrollTo({ top: root.scrollHeight });
    });
    observer.observe(root);
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      root.removeEventListener("scroll", onScroll);
    };
  }, []);

  async function regenerate() {
    try {
      await runTurn({
        url: `/api/chats/${chat.id}/regenerate`,
        pendingKey: chat.id,
        onStart: () => router.invalidate(),
        onSettled: () => router.invalidate(),
      });
    } catch (cause) {
      toast.error(cause instanceof SendError ? cause.message : "That didn't work. Try again.");
    }
  }

  async function stop() {
    const id = live?.assistantMessageId ?? streamingMessage?.id;
    if (!id) return;
    await stopReply({ data: { messageId: id } });
    if (!live) await router.invalidate();
  }

  async function move(projectId: string | null, name: string) {
    try {
      await moveChat({ data: { chatId: chat.id, projectId } });
      await router.invalidate();
      toast.success(projectId ? `Moved to ${name}` : `Removed from ${name}`);
    } catch {
      toast.error("That didn't work. Try again.");
    }
  }

  return (
    <>
      <PageHeader
        title={<span data-testid="chat-title">{chat.title}</span>}
        description={
          chat.project ? (
            <Link
              to="/projects/$projectId"
              params={{ projectId: chat.project.id }}
              className="hover:text-foreground"
            >
              {chat.project.name}
            </Link>
          ) : undefined
        }
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon-sm" aria-label="Chat options" data-testid="chat-actions" />
              }
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuItem onClick={() => setRenaming(true)}>Rename</DropdownMenuItem>
              {sidebarProjects
                .filter((project) => project.id !== chat.project?.id)
                .map((project) => (
                  <DropdownMenuItem key={project.id} onClick={() => void move(project.id, project.name)}>
                    Move to {project.name}
                  </DropdownMenuItem>
                ))}
              {chat.project ? (
                <DropdownMenuItem onClick={() => void move(null, chat.project!.name)}>
                  Remove from {chat.project.name}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setDeleting(true)}>
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      <div ref={list} className="space-y-8">
        {chat.messages.map((message) => {
          const isLive = live && live.assistantMessageId === message.id;
          return (
            <ChatMessage
              key={message.id}
              message={message}
              text={isLive ? live.text || message.content : message.content}
              busy={generating}
              canRegenerate={message.id === lastAssistant?.id && message.id === lastMessage?.id}
              onRegenerate={() => void regenerate()}
            />
          );
        })}
      </div>

      <div className="sticky bottom-0 -mb-16 bg-background pb-4">
        <Composer chatId={chat.id} generating={generating} onStop={() => void stop()} />
      </div>

      {renaming ? <RenameDialog chatId={chat.id} title={chat.title} onClose={() => setRenaming(false)} /> : null}
      {deleting ? (
        <ConfirmDialog
          title="Delete this chat?"
          confirmLabel="Delete"
          destructive
          pending={deletePending}
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            setDeletePending(true);
            try {
              await deleteChat({ data: { chatId: chat.id } });
              await navigate({ to: "/" });
              await router.invalidate();
            } catch {
              toast.error("That didn't work. Try again.");
              setDeletePending(false);
              setDeleting(false);
            }
          }}
        >
          Its messages and files are deleted too.
        </ConfirmDialog>
      ) : null}
    </>
  );
}

function RenameDialog({ chatId, title, onClose }: { chatId: string; title: string; onClose: () => void }) {
  const router = useRouter();
  const [value, setValue] = useState(title);
  const [pending, setPending] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename chat</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!value.trim()) return;
            setPending(true);
            try {
              await renameChat({ data: { chatId, title: value } });
              await router.invalidate();
              onClose();
            } catch {
              toast.error("That didn't work. Try again.");
            } finally {
              setPending(false);
            }
          }}
        >
          <Input
            data-testid="rename-input"
            aria-label="Name"
            value={value}
            maxLength={120}
            onChange={(event) => setValue(event.target.value)}
          />
          <DialogFooter>
            <Button type="submit" data-testid="rename-save" pending={pending} disabled={!value.trim()}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
