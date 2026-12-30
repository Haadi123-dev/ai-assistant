import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Every row carries the Gateway's user id (`user.id`) of the member it
// belongs to, and every query filters by it: nothing here is shared.

/** One row per member, made the first time they open the app. */
export const members = sqliteTable("members", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  aboutMe: text("about_me").notNull().default(""),
  responseStyle: text("response_style").notNull().default(""),
  memoryEnabled: integer("memory_enabled", { mode: "boolean" })
    .notNull()
    .default(true),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const memories = sqliteTable(
  "memories",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    content: text("content").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("memories_user").on(table.userId, table.createdAt)],
);

export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    instructions: text("instructions").notNull().default(""),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("projects_user").on(table.userId, table.updatedAt)],
);

/** A project's reference file: its text goes into every reply in the project. */
export const projectFiles = sqliteTable(
  "project_files",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    projectId: text("project_id").notNull(),
    name: text("name").notNull(),
    size: integer("size").notNull(),
    content: text("content").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("project_files_project").on(table.projectId)],
);

export const chats = sqliteTable(
  "chats",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    projectId: text("project_id"),
    title: text("title").notNull(),
    createdAt: integer("created_at").notNull(),
    /** The last message's time: the history lists newest activity first. */
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("chats_user").on(table.userId, table.updatedAt),
    index("chats_project").on(table.projectId),
  ],
);

export type MessageStatus = "done" | "streaming" | "stopped" | "error";

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    chatId: text("chat_id").notNull(),
    role: text("role", { enum: ["user", "assistant"] }).notNull(),
    content: text("content").notNull(),
    status: text("status", {
      enum: ["done", "streaming", "stopped", "error"],
    })
      .notNull()
      .default("done"),
    error: text("error"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("messages_chat").on(table.chatId, table.createdAt)],
);

/** A file sent with a message; its bytes are in R2 under `key`. */
export const attachments = sqliteTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    chatId: text("chat_id").notNull(),
    messageId: text("message_id").notNull(),
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    kind: text("kind", { enum: ["image", "text"] }).notNull(),
    size: integer("size").notNull(),
    key: text("key").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("attachments_message").on(table.messageId),
    index("attachments_chat").on(table.chatId),
  ],
);
