// Shared helpers for the suites. The fake model below stands in for the
// Gateway's AI route (/api/ai/default/v1/chat/completions) and records every
// request so a suite can see which context a reply was generated with.
import { expect } from "/home/user/oss-new/control/runtime/index.mjs";

const FAKE_AI = `
const calls = [];
let flakySeen = false;
let hintsSeen = 0;
const encoder = new TextEncoder();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PALINDROME = [
  "Here's a compact way to do it in Python:\\n\\n",
  "\`\`\`python\\n",
  "def is_palindrome(text: str) -> bool:\\n",
  "    cleaned = [c.lower() for c in text if c.isalnum()]\\n",
  "    return cleaned == cleaned[::-1]\\n",
  "\`\`\`\\n\\n",
  "It ignores case, spaces and punctuation, so ",
  "\`is_palindrome(\\"A man, a plan, a canal: Panama\\")\` returns \`True\`.",
];
const HINTS_A = [
  "Sure, here it is with type hints and a docstring:\\n\\n",
  "\`\`\`python\\n",
  "def is_palindrome(text: str) -> bool:\\n",
  "    \\"\\"\\"Return True if text reads the same both ways, ignoring case and punctuation.\\"\\"\\"\\n",
  "    cleaned = [c.lower() for c in text if c.isalnum()]\\n",
  "    return cleaned == cleaned[::-1]\\n",
  "\`\`\`",
];
const HINTS_B = [
  "Here's a version that stops at the first mismatch:\\n\\n",
  "\`\`\`python\\n",
  "def is_palindrome(text: str) -> bool:\\n",
  "    \\"\\"\\"Check for a palindrome, ignoring case and non-alphanumerics.\\"\\"\\"\\n",
  "    chars = [c.lower() for c in text if c.isalnum()]\\n",
  "    left, right = 0, len(chars) - 1\\n",
  "    while left < right:\\n",
  "        if chars[left] != chars[right]:\\n",
  "            return False\\n",
  "        left, right = left + 1, right - 1\\n",
  "    return True\\n",
  "\`\`\`",
];
const FASTER = [
  "For long strings the two-pointer version usually wins: ",
  "it returns at the first mismatch and never builds a reversed copy. ",
  "Both are **O(n)** in the worst case, but slicing allocates a second list of the same size.",
];
const LAUNCH = [
  "- Ship the beta to the first ten customers by March\\n",
  "- Hold weekly feedback calls during the beta\\n",
  "- Open sign-ups once onboarding takes under five minutes",
];
function lastUserText(messages) {
  const last = [...messages].reverse().find((m) => m.role === "user");
  if (!last) return "";
  if (typeof last.content === "string") return last.content;
  return last.content.filter((p) => p.type === "text").map((p) => p.text).join("\\n");
}
export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/__calls") return Response.json(calls);
    if (!url.pathname.endsWith("/chat/completions")) {
      return Response.json({ error: "unexpected path " + url.pathname }, { status: 404 });
    }
    const body = await request.json();
    calls.push({ path: url.pathname, body });
    const text = lastUserText(body.messages);
    if (/launch plan/i.test(text) && !flakySeen) {
      flakySeen = true;
      return new Response("upstream overloaded", { status: 502 });
    }
    let pieces;
    let delay = 15;
    if (/type hints/i.test(text)) {
      hintsSeen += 1;
      pieces = hintsSeen % 2 === 1 ? HINTS_A : HINTS_B;
    } else if (/palindrome/i.test(text)) pieces = PALINDROME;
    else if (/faster/i.test(text)) pieces = FASTER;
    else if (/short ones/i.test(text)) pieces = ["For short strings the difference is negligible, ", "so I'd keep the slicing version: it is easier to read."];
    else if (/launch plan/i.test(text)) pieces = LAUNCH;
    else if (/step by step/i.test(text)) {
      delay = 150;
      pieces = [];
      for (let i = 1; i <= 80; i++) pieces.push("Step " + i + " of the explanation. ");
      pieces.push("FULL-REPLY-END");
    } else {
      pieces = ["Happy to help. ", "Here is a short, ", "practical answer ", "to your question."];
    }
    if (!body.stream) {
      return Response.json({ choices: [{ index: 0, message: { role: "assistant", content: pieces.join("") }, finish_reason: "stop" }] });
    }
    const stream = new ReadableStream({
      async start(controller) {
        try {
          for (const piece of pieces) {
            await sleep(delay);
            controller.enqueue(encoder.encode("data: " + JSON.stringify({ choices: [{ index: 0, delta: { content: piece } }] }) + "\\n\\n"));
          }
          controller.enqueue(encoder.encode("data: " + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }) + "\\n\\n"));
          controller.enqueue(encoder.encode("data: [DONE]\\n\\n"));
          controller.close();
        } catch {}
      },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream" } });
  },
};
`;

/** startRuntime options that put the fake model behind the Gateway binding. */
export const withFakeModel = {
  bindings: { EVERY_APP_GATEWAY: { type: "worker", worker: "fake-ai" } },
  workers: [
    {
      config: {
        name: "fake-ai",
        compatibilityDate: "2026-06-01",
        manifest: { mainModule: "fake.mjs", modules: { "fake.mjs": { type: "esm", contents: FAKE_AI } } },
      },
    },
  ],
};

/** The requests the app sent to the fake model, oldest first. */
export async function modelCalls(runtime) {
  const worker = await runtime.mf.getWorker("fake-ai");
  return (await worker.fetch("http://fake/__calls")).json();
}

/** The system prompt and the text of every message of one model request. */
export function flatten(call) {
  return call.body.messages
    .map((m) =>
      typeof m.content === "string"
        ? m.content
        : m.content.map((p) => (p.type === "text" ? p.text : `[${p.type}:${p.image_url?.url?.slice(0, 22) ?? ""}]`)).join("\n"),
    )
    .join("\n---\n");
}

/** POST /api/chats/send as `role`; resolves to { status, events, text }, the events read from the server-sent stream. */
export async function sendMessage(runtime, role, { content, chatId, projectId, files = [] }) {
  const form = new FormData();
  form.set("content", content);
  if (chatId) form.set("chatId", chatId);
  if (projectId) form.set("projectId", projectId);
  for (const file of files) form.append("files", new Blob([file.buffer], { type: file.mimeType }), file.name);
  const response = await runtime.fetch("/api/chats/send", { role, method: "POST", body: form });
  const text = await response.text();
  const events = response.ok
    ? text.split("\n").filter((line) => line.startsWith("data: ")).map((line) => JSON.parse(line.slice(6)))
    : [];
  return { status: response.status, events, text };
}

export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** Type into the composer and send, waiting for the send request to go out. */
export async function compose(page, text) {
  const input = page.getByTestId("composer-input");
  await input.fill(text);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/chats/send") && r.request().method() === "POST"),
    page.getByTestId("composer-send").click(),
  ]);
}

/** The assistant messages on screen. */
export const assistantMessages = (page) => page.locator('[data-testid="message"][data-role="assistant"]');
export const userMessages = (page) => page.locator('[data-testid="message"][data-role="user"]');

/** Wait until no reply in the chat is still generating. */
export async function settled(page) {
  await expect(page.getByTestId("composer-stop")).toHaveCount(0, { timeout: 20_000 });
}

/** Opens an empty chat from the sidebar and waits until its page is on screen. */
export async function openNewChat(page) {
  await page.getByTestId("new-chat").first().click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByRole("heading", { level: 1, name: "New chat" })).toBeVisible();
}
