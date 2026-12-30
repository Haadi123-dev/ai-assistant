// Persistence: chats, replies, attachments, projects, files and personalization
// survive a restart of the Workers.
import { startRuntime, expect } from "/home/user/oss-new/control/runtime/index.mjs";
import { PNG, assistantMessages, compose, settled, userMessages, withFakeModel } from "./support.mjs";

const runtime = await startRuntime(withFakeModel);
try {
  let context = await runtime.context("owner");
  let page = await context.newPage();
  await page.goto("/");
  await page.getByTestId("composer-file-input").setInputFiles([{ name: "sketch.png", mimeType: "image/png", buffer: PNG }]);
  await compose(page, "Is this palindrome sketch readable?");
  await page.waitForURL(/\/c\/[\w-]+$/);
  await settled(page);
  const chatUrl = page.url();
  await page.goto("/settings");
  await page.getByTestId("about-me").fill("I teach chemistry to teenagers.");
  await page.getByTestId("save-instructions").click();
  await expect(page.getByText("Instructions saved")).toBeVisible();
  await page.getByTestId("memory-input").fill("Lives in Lisbon");
  await page.getByTestId("memory-add").click();
  await expect(page.getByTestId("memory-item")).toHaveCount(1);
  await page.getByTestId("new-project").first().click();
  await page.getByTestId("project-name").fill("Lesson plans");
  await page.getByTestId("project-instructions").fill("Keep examples safe for a school lab.");
  await page.getByTestId("project-save").click();
  await page.waitForURL(/\/projects\/[\w-]+$/);
  const projectUrl = page.url();
  await page.getByTestId("project-file-input").setInputFiles([{ name: "syllabus.md", mimeType: "text/markdown", buffer: Buffer.from("Week 1: acids and bases") }]);
  await expect(page.getByTestId("project-file")).toHaveCount(1);
  await context.close();

  await runtime.restart();

  context = await runtime.context("owner");
  page = await context.newPage();
  await page.goto(chatUrl);
  await expect(userMessages(page).first()).toContainText("Is this palindrome sketch readable?");
  await expect(assistantMessages(page).first()).toContainText("def is_palindrome");
  const thumb = userMessages(page).first().locator('img[data-testid="message-attachment-image"]');
  await expect(thumb).toBeVisible();
  const src = await thumb.getAttribute("src");
  const image = await runtime.fetch(src.startsWith("/") ? src : new URL(src).pathname, { role: "owner" });
  expect(image.status).toBe(200);
  await expect(page.getByTestId("chat-link").first()).toContainText("Is this palindrome sketch");
  await page.goto("/settings");
  await expect(page.getByTestId("about-me")).toHaveValue("I teach chemistry to teenagers.");
  await expect(page.getByTestId("memory-item")).toContainText("Lives in Lisbon");
  await page.goto(projectUrl);
  await expect(page.getByTestId("project-title")).toHaveText("Lesson plans");
  await expect(page.getByTestId("project-instructions-text")).toContainText("safe for a school lab");
  await expect(page.getByTestId("project-file")).toContainText("syllabus.md");
  await context.close();
} finally {
  await runtime.close();
}
console.log("persistence: ok");
