import { Link } from "@tanstack/react-router";
import { FolderClosed, Plus, Settings2, SquarePen } from "lucide-react";
import { useEffect, useState } from "react";
import { ProjectDialog } from "@/client/components/ProjectDialog";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { searchChats } from "@/serverFunctions/chats";
import type { ChatSummary } from "@/server/chats";

const ROW =
  "flex items-center gap-2 truncate rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground";
const ACTIVE = { className: "bg-sidebar-accent text-sidebar-accent-foreground font-medium" };

/** The member's projects and chats, newest activity first, with a search over both titles and messages. */
export function ChatSidebar({
  chats,
  projects,
}: {
  chats: ChatSummary[];
  projects: { id: string; name: string }[];
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ChatSummary[] | null>(null);
  const [creating, setCreating] = useState(false);
  const term = query.trim();

  useEffect(() => {
    if (!term) {
      setResults(null);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      searchChats({ data: { query: term } })
        .then((found) => current && setResults(found))
        .catch(() => current && setResults([]));
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [term]);

  const shown = term ? results : chats;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-2 p-3">
        <Button
          variant="outline"
          className="w-full justify-start"
          data-testid="new-chat"
          nativeButton={false}
          render={<Link to="/" />}
        >
          <SquarePen data-icon="inline-start" />
          New chat
        </Button>
        <Input
          type="search"
          data-testid="chat-search"
          aria-label="Search chats"
          placeholder="Search chats"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 pb-3">
        {term ? null : (
          <section className="space-y-1">
            <div className="flex items-center justify-between px-2">
              <h2 className="text-xs font-medium text-muted-foreground">Projects</h2>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="New project"
                data-testid="new-project"
                onClick={() => setCreating(true)}
              >
                <Plus />
              </Button>
            </div>
            <ul>
              {projects.map((project) => (
                <li key={project.id}>
                  <Link
                    to="/projects/$projectId"
                    params={{ projectId: project.id }}
                    data-testid="project-link"
                    className={ROW}
                    activeProps={ACTIVE}
                  >
                    <FolderClosed className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="truncate">{project.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="space-y-1">
          <h2 className="px-2 text-xs font-medium text-muted-foreground">
            {term ? "Results" : "Chats"}
          </h2>
          {shown === null ? null : shown.length === 0 ? (
            <p className="px-2 text-sm text-muted-foreground">
              {term ? "No chats match." : "No chats yet."}
            </p>
          ) : (
            <ul>
              {shown.map((chat) => (
                <li key={chat.id}>
                  <Link
                    to="/c/$chatId"
                    params={{ chatId: chat.id }}
                    data-testid="chat-link"
                    className={ROW}
                    activeProps={ACTIVE}
                  >
                    <span className="truncate">{chat.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </nav>
      <div className="border-t border-border p-3">
        <Link to="/settings" data-testid="settings-link" className={ROW} activeProps={ACTIVE}>
          <Settings2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          Instructions and memory
        </Link>
      </div>
      {creating ? <ProjectDialog onClose={() => setCreating(false)} /> : null}
    </div>
  );
}
