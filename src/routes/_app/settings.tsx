import { createFileRoute, useRouter } from "@tanstack/react-router";
import { Pencil, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/client/components/PageHeader";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { Switch } from "@/client/components/ui/switch";
import { Textarea } from "@/client/components/ui/textarea";
import {
  addMemory,
  deleteMemory,
  getSettings,
  saveInstructions,
  setMemoryEnabled,
  updateMemory,
} from "@/serverFunctions/settings";
import { APP_NAME } from "@/shared/app";

export const Route = createFileRoute("/_app/settings")({
  loader: () => getSettings(),
  head: () => ({ meta: [{ title: `Instructions and memory · ${APP_NAME}` }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const settings = Route.useLoaderData();
  const router = useRouter();
  const [aboutMe, setAboutMe] = useState(settings.aboutMe);
  const [responseStyle, setResponseStyle] = useState(settings.responseStyle);
  const [saving, setSaving] = useState(false);
  const [memory, setMemory] = useState("");
  const [adding, setAdding] = useState(false);

  async function run(work: () => Promise<unknown>, success?: string) {
    try {
      await work();
      await router.invalidate();
      if (success) toast.success(success);
      return true;
    } catch {
      toast.error("That didn't save. Try again.");
      return false;
    }
  }

  return (
    <>
      <PageHeader title="Instructions and memory" />

      <Section title="Instructions">
        <form
          className="space-y-4 rounded-xl border border-border bg-card px-5 py-4 shadow-xs"
          onSubmit={async (event) => {
            event.preventDefault();
            setSaving(true);
            await run(() => saveInstructions({ data: { aboutMe, responseStyle } }), "Instructions saved");
            setSaving(false);
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="about-me">About you</Label>
            <Textarea
              id="about-me"
              data-testid="about-me"
              value={aboutMe}
              maxLength={1500}
              onChange={(event) => setAboutMe(event.target.value)}
              className="max-h-60"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="response-style">How replies should be written</Label>
            <Textarea
              id="response-style"
              data-testid="response-style"
              value={responseStyle}
              maxLength={1500}
              onChange={(event) => setResponseStyle(event.target.value)}
              className="max-h-60"
            />
          </div>
          <div className="flex justify-end">
            <Button type="submit" data-testid="save-instructions" pending={saving}>
              Save
            </Button>
          </div>
        </form>
      </Section>

      <Section
        title="Memory"
        action={
          <div className="flex items-center gap-2">
            <Label htmlFor="memory-toggle" className="text-sm font-normal text-muted-foreground">
              Use in replies
            </Label>
            <Switch
              id="memory-toggle"
              data-testid="memory-toggle"
              checked={settings.memoryEnabled}
              onCheckedChange={(enabled) => void run(() => setMemoryEnabled({ data: { enabled } }))}
            />
          </div>
        }
      >
        <form
          className="flex gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!memory.trim()) return;
            setAdding(true);
            if (await run(() => addMemory({ data: { content: memory } }))) setMemory("");
            setAdding(false);
          }}
        >
          <Input
            data-testid="memory-input"
            aria-label="New memory"
            placeholder="Something to remember about you"
            value={memory}
            maxLength={1000}
            onChange={(event) => setMemory(event.target.value)}
            className="bg-card"
          />
          <Button type="submit" data-testid="memory-add" pending={adding} disabled={!memory.trim()}>
            Add
          </Button>
        </form>
        {settings.memories.length === 0 ? (
          <p className="text-sm text-muted-foreground">No memories yet.</p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-xs">
            {settings.memories.map((item) => (
              <MemoryRow key={item.id} memory={item} run={run} />
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

function MemoryRow({
  memory,
  run,
}: {
  memory: { id: string; content: string };
  run: (work: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(memory.content);
  const [pending, setPending] = useState(false);

  if (editing) {
    return (
      <li data-testid="memory-item" className="px-3 py-2">
        <form
          className="flex gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!value.trim()) return;
            setPending(true);
            if (await run(() => updateMemory({ data: { id: memory.id, content: value } }))) setEditing(false);
            setPending(false);
          }}
        >
          <Input
            data-testid="memory-edit-input"
            aria-label="Memory"
            value={value}
            maxLength={1000}
            autoFocus
            onChange={(event) => setValue(event.target.value)}
          />
          <Button type="submit" data-testid="memory-edit-save" pending={pending} disabled={!value.trim()}>
            Save
          </Button>
          <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </form>
      </li>
    );
  }
  return (
    <li data-testid="memory-item" className="flex items-center gap-2 py-2 pr-2 pl-5 text-sm">
      <span className="min-w-0 flex-1 break-words">{memory.content}</span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Edit memory"
        data-testid="memory-edit"
        className="text-muted-foreground"
        onClick={() => {
          setValue(memory.content);
          setEditing(true);
        }}
      >
        <Pencil />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Delete memory"
        data-testid="memory-delete"
        className="text-muted-foreground hover:text-destructive"
        onClick={() => void run(() => deleteMemory({ data: { id: memory.id } }))}
      >
        <Trash2 />
      </Button>
    </li>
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
