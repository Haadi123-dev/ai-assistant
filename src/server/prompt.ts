// What the model is sent: one system message with the member's instructions,
// memories and the project's context, then the conversation so far. Pure, so
// the rules are tested without a model.

interface ModelTextPart {
  type: "text";
  text: string;
}
interface ModelImagePart {
  type: "image_url";
  image_url: { url: string };
}
interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string | (ModelTextPart | ModelImagePart)[];
}

interface PromptContext {
  aboutMe: string;
  responseStyle: string;
  memories: string[];
  project: {
    name: string;
    instructions: string;
    files: { name: string; content: string }[];
  } | null;
}

export interface HistoryMessage {
  role: "user" | "assistant";
  content: string;
  files: { name: string; kind: "image" | "text"; text?: string; dataUrl?: string }[];
}

/** Older messages are left out past this many characters of conversation. */
const HISTORY_BUDGET = 200_000;

function systemPrompt(context: PromptContext): string {
  const parts = [
    "You are a helpful, accurate assistant. Use Markdown when it makes an answer clearer, and fenced code blocks for code.",
  ];
  if (context.aboutMe) parts.push(`About the person you are talking to:\n${context.aboutMe}`);
  if (context.responseStyle) parts.push(`How they want you to respond:\n${context.responseStyle}`);
  if (context.memories.length > 0) {
    parts.push(
      `Things they asked you to remember:\n${context.memories.map((m) => `- ${m}`).join("\n")}`,
    );
  }
  if (context.project) {
    const { name, instructions, files } = context.project;
    parts.push(`This chat belongs to their project "${name}".`);
    if (instructions) parts.push(`Project instructions:\n${instructions}`);
    for (const file of files) {
      parts.push(`Project file "${file.name}":\n${fence(file.content)}`);
    }
  }
  return parts.join("\n\n");
}

function fence(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const ticks = "`".repeat(longest + 1);
  return `${ticks}\n${text}\n${ticks}`;
}

function userContent(message: HistoryMessage): ModelMessage["content"] {
  const texts = message.files
    .filter((file) => file.kind === "text")
    .map((file) => `Attached file "${file.name}":\n${fence(file.text ?? "")}`);
  const text = [message.content, ...texts].join("\n\n");
  const images = message.files.filter((file) => file.kind === "image" && file.dataUrl);
  if (images.length === 0) return text;
  return [
    { type: "text", text },
    ...images.map((file) => ({
      type: "image_url" as const,
      image_url: { url: file.dataUrl! },
    })),
  ];
}

function sizeOf(message: ModelMessage): number {
  return typeof message.content === "string"
    ? message.content.length
    : message.content.reduce(
        (total, part) => total + (part.type === "text" ? part.text.length : 1000),
        0,
      );
}

/** The request's messages: the system prompt, then as much of the conversation as fits, newest kept. */
export function buildMessages(context: PromptContext, history: HistoryMessage[]): ModelMessage[] {
  const conversation: ModelMessage[] = history.map((message) =>
    message.role === "user"
      ? { role: "user", content: userContent(message) }
      : { role: "assistant", content: message.content },
  );
  let used = 0;
  let first = conversation.length;
  while (first > 0) {
    const next = sizeOf(conversation[first - 1]!);
    if (used + next > HISTORY_BUDGET && first < conversation.length) break;
    used += next;
    first -= 1;
  }
  return [{ role: "system", content: systemPrompt(context) }, ...conversation.slice(first)];
}

/**
 * Reads a chat-completions server-sent event stream and yields each piece of
 * reply text as it arrives.
 */
export async function* readTextDeltas(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") return;
        let event: unknown;
        try {
          event = JSON.parse(data);
        } catch {
          continue;
        }
        const piece = (event as { choices?: { delta?: { content?: unknown } }[] })
          .choices?.[0]?.delta?.content;
        if (typeof piece === "string" && piece) yield piece;
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}
