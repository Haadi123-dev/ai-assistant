// Behavior: every frozen feature's main path (F001-F005), request-level checks
// on the server routes, one browser journey and one phone-sized smoke.
import { startRuntime, expect } from "/home/user/oss-new/control/runtime/index.mjs";
import {
  PNG, assistantMessages, openNewChat, compose, flatten, modelCalls, sendMessage, settled, userMessages, withFakeModel,
} from "./support.mjs";

const lastCall = async (runtime) => (await modelCalls(runtime)).at(-1);

// ---------------------------------------------------------------- with a model
let runtime = await startRuntime(withFakeModel);
try {
  // Request-level: the send route's rules.
  const empty = await sendMessage(runtime, "owner", { content: "   " });
  expect(empty.status).toBe(400);
  const badType = await sendMessage(runtime, "owner", {
    content: "Run this", files: [{ name: "setup.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") }],
  });
  expect(badType.status).toBe(400);
  expect(badType.text).toContain("setup.exe");
  const tooMany = await sendMessage(runtime, "owner", {
    content: "Six notes", files: Array.from({ length: 6 }, (_, i) => ({ name: `n${i}.txt`, mimeType: "text/plain", buffer: Buffer.from("x") })),
  });
  expect(tooMany.status).toBe(400);
  const tooBig = await sendMessage(runtime, "owner", {
    content: "Big picture", files: [{ name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(6 * 1024 * 1024) }],
  });
  expect(tooBig.status).toBe(400);

  // Request-level: a streamed reply, with an attachment the owner alone can fetch.
  const streamed = await sendMessage(runtime, "owner", {
    content: "Summarize my notes",
    files: [{ name: "notes.md", mimeType: "text/markdown", buffer: Buffer.from("Quarterly goal: ship offline sync") }],
  });
  expect(streamed.status).toBe(200);
  const start = streamed.events.find((e) => e.type === "start");
  expect(start.chatId).toBeTruthy();
  expect(streamed.events.filter((e) => e.type === "delta").length).toBeGreaterThan(1);
  expect(streamed.events.at(-1)).toMatchObject({ type: "done", status: "done" });
  const noteCall = await lastCall(runtime);
  expect(flatten(noteCall)).toContain("Quarterly goal: ship offline sync");
  const attachmentId = start.attachments[0].id;
  const own = await runtime.fetch(`/api/attachments/${attachmentId}`, { role: "owner" });
  expect(own.status).toBe(200);
  expect(await own.text()).toContain("Quarterly goal");
  expect((await runtime.fetch(`/api/attachments/${attachmentId}`, { role: "member" })).status).toBe(404);
  // A second message while one is generating is refused.
  const slow = sendMessage(runtime, "owner", { content: "Explain step by step how a message queue works" });
  await new Promise((r) => setTimeout(r, 1500));
  const slowChats = await (await runtime.database()).prepare("SELECT chat_id FROM messages WHERE status = 'streaming'").all();
  expect(slowChats.results.length).toBe(1);
  const busy = await sendMessage(runtime, "owner", { content: "Another question", chatId: slowChats.results[0].chat_id });
  expect(busy.status).toBe(409);
  await slow;

  // ------------------------------------------------------------ browser journey
  const context = await runtime.context("owner");
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://${runtime.hostname}` });
  const page = await context.newPage();
  await page.goto("/");
  await runtime.assertBackLink(page);

  // F001: empty messages can't be sent; a reply streams in with Markdown and code.
  await expect(page.getByTestId("composer-send")).toBeDisabled();
  await compose(page, "Write a Python function that checks whether a string is a palindrome");
  await page.waitForURL(/\/c\/[\w-]+$/);
  await expect(userMessages(page).first()).toContainText("checks whether a string is a palindrome");
  await expect(assistantMessages(page).first()).toContainText("def is_palindrome", { timeout: 15_000 });
  await settled(page);
  await expect(assistantMessages(page).first().locator("pre code")).toContainText("cleaned[::-1]");
  await expect(page.getByTestId("chat-title")).toHaveText(/^Write a Python function/);
  await expect(page.getByTestId("chat-link").first()).toContainText("Write a Python function");
  await page.getByTestId("code-copy").first().click();
  await expect(page.getByText("Code copied")).toBeVisible();
  await page.getByTestId("message-copy").first().click();
  await expect(page.getByText("Message copied")).toBeVisible();
  const palindromeUrl = page.url();

  // F001: earlier messages go with each reply; regenerate replaces the last one.
  await compose(page, "Can you add type hints and a docstring?");
  await expect(assistantMessages(page)).toHaveCount(2);
  await expect(assistantMessages(page).nth(1)).toContainText("type hints and a docstring");
  await settled(page);
  const followUp = await lastCall(runtime);
  const roles = followUp.body.messages.map((m) => m.role);
  expect(roles.slice(-3)).toEqual(["user", "assistant", "user"]);
  expect(flatten(followUp)).toContain("def is_palindrome");
  const before = await assistantMessages(page).nth(1).getByTestId("message-content").innerText();
  await page.getByTestId("message-regenerate").click();
  await expect(assistantMessages(page).nth(1).getByTestId("message-content")).not.toHaveText(before, { timeout: 15_000 });
  await settled(page);
  await expect(assistantMessages(page)).toHaveCount(2);
  await expect(assistantMessages(page).nth(1)).toContainText("stops at the first mismatch");

  // F001: stop keeps the partial text; no send while a reply is generating.
  await openNewChat(page);
  await compose(page, "Explain step by step how hash maps handle collisions");
  await page.waitForURL(/\/c\/[\w-]+$/);
  await expect(assistantMessages(page).first().getByTestId("message-content")).toContainText("Step 3", { timeout: 15_000 });
  await expect(page.getByTestId("composer-stop")).toBeVisible();
  await expect(page.getByTestId("composer-send")).toHaveCount(0);
  await page.getByTestId("composer-stop").click();
  await expect(assistantMessages(page).first()).toHaveAttribute("data-status", "stopped", { timeout: 10_000 });
  await settled(page);
  const partial = await assistantMessages(page).first().getByTestId("message-content").innerText();
  expect(partial).toContain("Step 1");
  expect(partial).not.toContain("FULL-REPLY-END");
  await page.reload();
  await expect(assistantMessages(page).first().getByTestId("message-content")).toContainText("Step 1");
  await expect(assistantMessages(page).first()).not.toContainText("FULL-REPLY-END");
  const slowUrl = page.url();

  // F001: a failed call shows an error, keeps the message, and retry works.
  await openNewChat(page);
  await compose(page, "Summarize our launch plan in three bullets");
  await page.waitForURL(/\/c\/[\w-]+$/);
  await expect(page.getByTestId("reply-error")).toBeVisible({ timeout: 15_000 });
  await expect(userMessages(page).first()).toContainText("Summarize our launch plan");
  await page.getByTestId("reply-retry").click();
  await expect(assistantMessages(page).last()).toContainText("Ship the beta", { timeout: 15_000 });
  await expect(page.getByTestId("reply-error")).toHaveCount(0);
  await settled(page);

  // F004: attachments: refused types, chips, thumbnails, and what the model gets.
  await openNewChat(page);
  await page.getByTestId("composer-file-input").setInputFiles([
    { name: "roadmap.md", mimeType: "text/markdown", buffer: Buffer.from("# Roadmap\nQ3: offline sync and shared folders") },
    { name: "whiteboard.png", mimeType: "image/png", buffer: PNG },
    { name: "installer.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") },
  ]);
  await expect(page.getByTestId("composer-file-error")).toContainText("installer.exe");
  await expect(page.getByTestId("composer-attachment")).toHaveCount(2);
  await compose(page, "What is planned for Q3 according to these files?");
  await page.waitForURL(/\/c\/[\w-]+$/);
  await settled(page);
  const sent = userMessages(page).first();
  await expect(sent.getByTestId("message-attachment")).toHaveCount(2);
  await expect(sent.getByTestId("message-attachment").filter({ hasText: "roadmap.md" })).toBeVisible();
  const thumb = sent.locator('img[data-testid="message-attachment-image"]');
  await expect(thumb).toBeVisible();
  const attachmentCall = await lastCall(runtime);
  const flat = flatten(attachmentCall);
  expect(flat).toContain("Q3: offline sync and shared folders");
  expect(flat).toContain("[image_url:data:image/png;base64");
  const thumbSrc = await thumb.getAttribute("src");
  expect(thumbSrc.startsWith("/") || new URL(thumbSrc).hostname === runtime.hostname).toBe(true);
  const thumbPath = thumbSrc.startsWith("/") ? thumbSrc : new URL(thumbSrc).pathname;
  const image = await runtime.fetch(thumbPath, { role: "owner" });
  expect(image.status).toBe(200);
  expect(image.headers.get("content-type")).toContain("image/png");
  expect((await runtime.fetch(thumbPath, { role: "member" })).status).toBe(404);
  const attachmentsUrl = page.url();

  // F005: custom instructions and memories reach every new reply.
  await page.getByTestId("settings-link").first().click();
  await page.waitForURL(/\/settings$/);
  await page.getByTestId("about-me").fill("I'm a backend developer who mostly writes Python and Go.");
  await page.getByTestId("response-style").fill("Be concise and show code first.");
  await page.getByTestId("save-instructions").click();
  await expect(page.getByText("Instructions saved")).toBeVisible();
  await page.getByTestId("memory-input").fill("Prefers metric units");
  await page.getByTestId("memory-add").click();
  await expect(page.getByTestId("memory-item").filter({ hasText: "Prefers metric units" })).toBeVisible();
  await page.getByTestId("memory-input").fill("Has a cat named Miso");
  await page.getByTestId("memory-add").click();
  const miso = page.getByTestId("memory-item").filter({ hasText: "Has a cat named Miso" });
  await expect(miso).toBeVisible();
  await miso.getByTestId("memory-delete").click();
  await expect(miso).toHaveCount(0);
  const metric = page.getByTestId("memory-item").filter({ hasText: "Prefers metric units" });
  await metric.getByTestId("memory-edit").click();
  await page.getByTestId("memory-edit-input").fill("Prefers metric units and 24-hour time");
  await page.getByTestId("memory-edit-save").click();
  await expect(page.getByTestId("memory-item").filter({ hasText: "24-hour time" })).toBeVisible();

  // F005: save a message from the chat to memory.
  await page.goto(slowUrl);
  await userMessages(page).first().getByTestId("message-remember").click();
  await expect(page.getByTestId("memory-dialog-input")).toHaveValue(/hash maps/);
  await page.getByTestId("memory-dialog-input").fill("Is learning how hash maps work");
  await page.getByTestId("memory-dialog-save").click();
  await expect(page.getByText("Saved to memory")).toBeVisible();

  await page.goto(palindromeUrl);
  await compose(page, "Which one is faster for long strings?");
  await settled(page);
  let system = flatten(await lastCall(runtime));
  expect(system).toContain("backend developer who mostly writes Python and Go");
  expect(system).toContain("Be concise and show code first.");
  expect(system).toContain("Prefers metric units and 24-hour time");
  expect(system).toContain("Is learning how hash maps work");

  await page.goto("/settings");
  await expect(page.getByTestId("memory-item")).toHaveCount(2);
  await page.getByTestId("memory-toggle").click();
  await expect(page.getByTestId("memory-toggle")).toHaveAttribute("aria-checked", "false");
  await page.goto(palindromeUrl);
  await compose(page, "And for short ones?");
  await settled(page);
  system = flatten(await lastCall(runtime));
  expect(system).toContain("Be concise and show code first.");
  expect(system).not.toContain("Prefers metric units");

  // F003: projects with instructions and files that every chat in them uses.
  await page.getByTestId("new-project").first().click();
  await page.getByTestId("project-name").fill("Garden planner");
  await page.getByTestId("project-instructions").fill("Answer as a friendly gardening coach. Keep replies under 150 words.");
  await page.getByTestId("project-save").click();
  await page.waitForURL(/\/projects\/[\w-]+$/);
  const projectUrl = page.url();
  await expect(page.getByTestId("project-title")).toHaveText("Garden planner");
  await page.getByTestId("project-file-input").setInputFiles([
    { name: "beds.txt", mimeType: "text/plain", buffer: Buffer.from("Bed A: tomatoes and basil. Bed B: carrots and onions.") },
    { name: "frost-dates.csv", mimeType: "text/csv", buffer: Buffer.from("last_frost,first_frost\n2026-04-20,2026-10-15") },
  ]);
  await expect(page.getByTestId("project-file")).toHaveCount(2);
  await compose(page, "What should I plant next to the tomatoes?");
  await page.waitForURL(/\/c\/[\w-]+$/);
  await settled(page);
  system = flatten(await lastCall(runtime));
  expect(system).toContain("friendly gardening coach");
  expect(system).toContain("Bed A: tomatoes and basil");
  expect(system).toContain("2026-04-20");
  await page.goto(projectUrl);
  await expect(page.getByTestId("project-chat")).toHaveCount(1);
  await expect(page.getByTestId("project-chat")).toContainText("What should I plant");
  await page.getByTestId("project-file").filter({ hasText: "frost-dates.csv" }).getByTestId("project-file-delete").click();
  await expect(page.getByTestId("project-file")).toHaveCount(1);
  await page.getByTestId("project-edit").click();
  await page.getByTestId("project-name").fill("Vegetable garden");
  await page.getByTestId("project-instructions").fill("Answer as a friendly gardening coach. Suggest companion plants.");
  await page.getByTestId("project-save").click();
  await expect(page.getByTestId("project-title")).toHaveText("Vegetable garden");
  await expect(page.getByTestId("project-instructions-text")).toContainText("Suggest companion plants.");

  // F003: move an existing chat into the project and out again.
  await page.goto(attachmentsUrl);
  await page.getByTestId("chat-actions").click();
  await page.getByRole("menuitem", { name: "Move to Vegetable garden" }).click();
  await expect(page.getByText("Moved to Vegetable garden")).toBeVisible();
  await compose(page, "Any thoughts on the roadmap?");
  await settled(page);
  expect(flatten(await lastCall(runtime))).toContain("Suggest companion plants.");
  await page.goto(projectUrl);
  await expect(page.getByTestId("project-chat")).toHaveCount(2);
  await page.goto(attachmentsUrl);
  await page.getByTestId("chat-actions").click();
  await page.getByRole("menuitem", { name: "Remove from Vegetable garden" }).click();
  await expect(page.getByText("Removed from Vegetable garden")).toBeVisible();
  await page.goto(projectUrl);
  await expect(page.getByTestId("project-chat")).toHaveCount(1);
  const projectChatHref = await page.getByTestId("project-chat").getAttribute("href");

  // F003: deleting a project deletes its chats after a confirmation.
  await page.getByTestId("project-delete").click();
  await page.getByTestId("confirm-delete").click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByTestId("project-link")).toHaveCount(0);
  const goneChat = await runtime.fetch(projectChatHref, { role: "owner" });
  expect(goneChat.status).toBe(404);

  // F002: rename, search titles and message text, newest activity first, delete.
  await page.goto(palindromeUrl);
  await page.getByTestId("chat-actions").click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByTestId("rename-input").fill("Palindrome checker in Python");
  await page.getByTestId("rename-save").click();
  await expect(page.getByTestId("chat-title")).toHaveText("Palindrome checker in Python");
  await expect(page.getByTestId("chat-link").filter({ hasText: "Palindrome checker in Python" })).toHaveCount(1);
  await page.goto(slowUrl);
  await compose(page, "Thanks, that is enough for now");
  await settled(page);
  await expect(page.getByTestId("chat-link").first()).toContainText("Explain step by step how hash maps");
  await page.getByTestId("chat-search").fill("canal");
  await expect(page.getByTestId("chat-link")).toHaveCount(1);
  await expect(page.getByTestId("chat-link")).toContainText("Palindrome checker in Python");
  await page.getByTestId("chat-search").fill("launch plan");
  await expect(page.getByTestId("chat-link")).toHaveCount(1);
  await expect(page.getByTestId("chat-link")).toContainText("Summarize our launch plan");
  await page.getByTestId("chat-search").fill("");
  await page.goto(attachmentsUrl);
  await page.getByTestId("chat-actions").click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByTestId("confirm-delete").click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByTestId("chat-link").filter({ hasText: "What is planned for Q3" })).toHaveCount(0);
  expect((await runtime.fetch(new URL(attachmentsUrl).pathname, { role: "owner" })).status).toBe(404);
  expect((await runtime.fetch(thumbPath, { role: "owner" })).status).toBe(404);

  // The picture: a finished conversation with code on screen.
  await page.goto(palindromeUrl);
  await expect(assistantMessages(page).first()).toContainText("def is_palindrome");
  await expect(page.getByTestId("chat-title")).toHaveText("Palindrome checker in Python");
  await runtime.assertBackLink(page);
  await runtime.screenshot(page);

  // Phone-sized smoke: the composer and the chat list fit a phone.
  const phone = await runtime.context("owner", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const small = await phone.newPage();
  await small.goto("/");
  await expect(small.getByTestId("composer-input")).toBeVisible();
  await small.getByTestId("open-sidebar").click();
  await expect(small.getByRole("dialog").getByTestId("chat-link").first()).toBeVisible();
  await small.getByRole("dialog").getByTestId("chat-link").filter({ hasText: "Palindrome checker" }).click();
  await expect(assistantMessages(small).first()).toContainText("def is_palindrome");
  await phone.close();
  await context.close();
} finally {
  await runtime.close();
}

// ----------------------------------------------------- with no model set up
runtime = await startRuntime();
try {
  const refused = await sendMessage(runtime, "member", { content: "Hello there" });
  expect(refused.status).toBe(200);
  expect(refused.events.at(-1).type).toBe("error");
  const page = await (await runtime.context("member")).newPage();
  await page.goto("/");
  await compose(page, "Draft a polite reminder about the team offsite");
  await page.waitForURL(/\/c\/[\w-]+$/);
  await expect(page.getByTestId("reply-error")).toContainText("No AI model is set up");
  await expect(page.getByTestId("reply-retry")).toBeVisible();
  await expect(userMessages(page).first()).toContainText("polite reminder about the team offsite");
  await page.reload();
  await expect(userMessages(page).first()).toContainText("polite reminder about the team offsite");
  await expect(page.getByTestId("reply-error")).toBeVisible();
} finally {
  await runtime.close();
}
console.log("behavior: ok");
