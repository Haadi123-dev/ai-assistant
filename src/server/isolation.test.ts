import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";

// An in-memory SQLite with the app's migrations stands in for D1.
const testDb = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/db", () => ({
  get db() {
    return testDb.current;
  },
}));

const chats = await import("./chats");
const projects = await import("./projects");
const members = await import("./members");
const { buildMessages } = await import("./prompt");

let db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  db = drizzle(createClient({ url: ":memory:" }), { schema });
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
  });
  testDb.current = db;
});

async function seedChat(userId: string, title: string, text: string, projectId: string | null = null) {
  const id = crypto.randomUUID();
  const now = Date.now();
  await db.insert(schema.chats).values({ id, userId, projectId, title, createdAt: now, updatedAt: now });
  await db.insert(schema.messages).values({
    id: crypto.randomUUID(), userId, chatId: id, role: "user", content: text, createdAt: now, updatedAt: now,
  });
  return id;
}

describe("chats", () => {
  it("are private to their owner, searchable by title and text", async () => {
    const mine = await seedChat("alice", "Trip ideas", "Somewhere with mountains");
    await seedChat("bob", "Bob's mountains", "Mountains for bob");

    expect((await chats.listChats("alice")).map((c) => c.id)).toEqual([mine]);
    expect((await chats.listChats("alice", "mountains")).map((c) => c.id)).toEqual([mine]);
    expect(await chats.listChats("alice", "100%")).toEqual([]);
    expect(await chats.getChat("bob", mine)).toBeNull();
    expect(await chats.renameChat("bob", { chatId: mine, title: "Taken" })).toBeNull();
    expect(await chats.deleteChat("bob", mine)).toBeNull();
    expect((await chats.getChat("alice", mine))?.messages).toHaveLength(1);
    expect(await chats.deleteChat("alice", mine)).toEqual([]);
    expect(await chats.getChat("alice", mine)).toBeNull();
  });

  it("get a short title from the first message", () => {
    expect(chats.titleFrom("Hello")).toBe("Hello");
    const long = chats.titleFrom("Write a Python function that checks whether a string is a palindrome");
    expect(long.length).toBeLessThanOrEqual(51);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("projects", () => {
  it("are private, and deleting one deletes its chats", async () => {
    const project = await projects.createProject("alice", { name: "Garden", instructions: "Be brief" });
    const inside = await seedChat("alice", "Tomatoes", "When to plant", project.id);
    const outside = await seedChat("alice", "Other", "Unrelated");
    const theirs = await seedChat("bob", "Bob's", "hi");

    expect(await projects.getProject("bob", project.id)).toBeNull();
    expect(await projects.addProjectFiles("bob", project.id, [{ name: "x.txt", size: 1, content: "x" }])).toBeNull();
    expect(await chats.moveChat("bob", { chatId: outside, projectId: project.id })).toBe(false);
    expect(await chats.moveChat("alice", { chatId: theirs, projectId: project.id })).toBe(false);
    expect(await chats.moveChat("alice", { chatId: outside, projectId: project.id })).toBe(true);
    await projects.addProjectFiles("alice", project.id, [{ name: "beds.txt", size: 5, content: "Bed A" }]);
    const context = await projects.projectContext("alice", project.id);
    expect(context?.files.map((f) => f.content)).toEqual(["Bed A"]);

    expect(await projects.deleteProject("bob", project.id)).toBeNull();
    expect(await projects.deleteProject("alice", project.id)).toEqual([]);
    expect(await chats.getChat("alice", inside)).toBeNull();
    expect(await chats.getChat("alice", outside)).toBeNull();
    expect(await chats.getChat("bob", theirs)).not.toBeNull();
  });
});

describe("personalization", () => {
  it("belongs to one member and reaches the system prompt", async () => {
    await members.ensureMember({ id: "alice", email: "alice@example.test" });
    await members.ensureMember({ id: "bob", email: "bob@example.test" });
    await members.saveInstructions("alice", { aboutMe: "I garden", responseStyle: "Short" });
    const memory = await members.addMemory("alice", "Lives in Lisbon");
    expect(await members.updateMemory("bob", { id: memory.id, content: "Hijacked" })).toBeNull();
    expect(await members.deleteMemory("bob", memory.id)).toBeNull();
    expect((await members.getPersonalization("bob")).memories).toEqual([]);

    const alice = await members.getPersonalization("alice");
    const [system] = buildMessages(
      { aboutMe: alice.aboutMe, responseStyle: alice.responseStyle, memories: alice.memories.map((m) => m.content), project: null },
      [{ role: "user", content: "Hi", files: [] }],
    );
    expect(system?.content).toContain("I garden");
    expect(system?.content).toContain("Lives in Lisbon");
  });
});
