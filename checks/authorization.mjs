// Authorization: private paths, no public routes, every object private to its
// owner (admins included), and no sign-in of the app's own (X001).
import { startRuntime, expect } from "/home/user/oss-new/control/runtime/index.mjs";
import { sendMessage } from "./support.mjs";

const runtime = await startRuntime();
try {
  await runtime.assertPrivateAccess(["/", "/settings"]);
  expect(runtime.manifest.public ?? []).toEqual([]);

  // Anonymous and outsider callers never reach the server routes.
  for (const role of [undefined, "outsider"]) {
    const send = await sendMessage(runtime, role, { content: "hello" });
    expect([401, 403]).toContain(send.status);
  }

  // The owner (an admin) keeps a chat with an attachment.
  const owned = await sendMessage(runtime, "owner", {
    content: "Private salary notes for the budget review",
    files: [{ name: "salaries.csv", mimeType: "text/csv", buffer: Buffer.from("name,salary\nAda,100") }],
  });
  expect(owned.status).toBe(200);
  const start = owned.events.find((e) => e.type === "start");
  const chatId = start.chatId;
  const attachmentId = start.attachments[0].id;

  for (const role of [undefined, "outsider"]) {
    expect([401, 403]).toContain((await runtime.fetch(`/api/attachments/${attachmentId}`, role ? { role } : {})).status);
    expect([401, 403]).toContain((await runtime.fetch(`/c/${chatId}`, role ? { role } : {})).status);
  }
  // Another member can't read, extend, regenerate or fetch from it.
  const read = await runtime.fetch(`/c/${chatId}`, { role: "member" });
  expect(read.status).toBe(404);
  expect(await read.text()).not.toContain("Private salary notes");
  expect((await runtime.fetch(`/api/attachments/${attachmentId}`, { role: "member" })).status).toBe(404);
  expect((await sendMessage(runtime, "member", { content: "let me in", chatId })).status).toBe(404);
  const regen = await runtime.fetch(`/api/chats/${chatId}/regenerate`, { role: "member", method: "POST" });
  expect(regen.status).toBe(404);
  const messages = await (await runtime.database()).prepare("SELECT content FROM messages WHERE chat_id = ?").bind(chatId).all();
  expect(messages.results.some((m) => m.content === "let me in")).toBe(false);
  expect((await runtime.fetch(`/api/chats/${chatId}/regenerate`, { role: "owner", method: "POST" })).status).toBe(200);

  // An admin can't read a member's chat either.
  const memberChat = await sendMessage(runtime, "member", { content: "My performance review worries" });
  const memberChatId = memberChat.events.find((e) => e.type === "start").chatId;
  expect((await runtime.fetch(`/c/${memberChatId}`, { role: "owner" })).status).toBe(404);
  expect((await runtime.fetch(`/c/${memberChatId}`, { role: "member" })).status).toBe(200);

  // Sidebar, search and settings show only the member's own things.
  const ownerContext = await runtime.context("owner");
  const ownerPage = await ownerContext.newPage();
  await ownerPage.goto("/settings");
  await ownerPage.getByTestId("memory-input").fill("Owner's private memory");
  await ownerPage.getByTestId("memory-add").click();
  await expect(ownerPage.getByTestId("memory-item")).toHaveCount(1);
  await ownerPage.getByTestId("about-me").fill("Owner's private instructions");
  await ownerPage.getByTestId("save-instructions").click();
  await expect(ownerPage.getByText("Instructions saved")).toBeVisible();
  await ownerPage.getByTestId("new-project").first().click();
  await ownerPage.getByTestId("project-name").fill("Owner's secret project");
  await ownerPage.getByTestId("project-save").click();
  await ownerPage.waitForURL(/\/projects\/[\w-]+$/);
  const projectId = new URL(ownerPage.url()).pathname.split("/").pop();
  await ownerPage.getByTestId("project-file-input").setInputFiles([
    { name: "plan.txt", mimeType: "text/plain", buffer: Buffer.from("Owner's plan") },
  ]);
  await expect(ownerPage.getByTestId("project-file")).toHaveCount(1);

  const memberPage = await (await runtime.context("member")).newPage();
  await memberPage.goto("/");
  await expect(memberPage.getByTestId("chat-link")).toHaveCount(1);
  await expect(memberPage.getByTestId("chat-link")).toContainText("My performance review");
  await expect(memberPage.getByTestId("project-link")).toHaveCount(0);
  await memberPage.getByTestId("chat-search").fill("salary");
  await expect(memberPage.getByTestId("chat-link")).toHaveCount(0);
  await memberPage.goto("/settings");
  await expect(memberPage.getByTestId("memory-item")).toHaveCount(0);
  await expect(memberPage.getByTestId("about-me")).toHaveValue("");
  const project = await runtime.fetch(`/projects/${projectId}`, { role: "member" });
  expect(project.status).toBe(404);
  expect(await project.text()).not.toContain("Owner's secret project");
  const upload = new FormData();
  upload.append("files", new Blob(["intrusion"], { type: "text/plain" }), "x.txt");
  expect((await runtime.fetch(`/api/projects/${projectId}/files`, { role: "member", method: "POST", body: upload })).status).toBe(404);
  expect((await sendMessage(runtime, "member", { content: "join", projectId })).status).toBe(404);
  const files = await (await runtime.database()).prepare("SELECT name FROM project_files").all();
  expect(files.results.map((f) => f.name)).toEqual(["plan.txt"]);

  // No sign-in of the app's own (X001): the Gateway signs people in.
  for (const path of ["/login", "/signin", "/sign-in", "/signup", "/logout", "/register"]) {
    expect((await runtime.fetch(path, { role: "member" })).status).toBe(404);
  }
  await memberPage.goto("/");
  await expect(memberPage.locator('input[type="password"]')).toHaveCount(0);
  await ownerContext.close();
} finally {
  await runtime.close();
}
console.log("authorization: ok");
