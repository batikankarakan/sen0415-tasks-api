// STUDENT NAME, STUDENT NUMBER
import { check, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const ROLES = ["user", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  // A SQL default runs for every row. A JavaScript Date.now() here would run once.
  createdAt: integer("created_at").notNull().default(sql`(strftime('%s','now'))`),
  // Bonus 9: what the user may do. Everyone starts as "user".
  role: text("role", { enum: ROLES }).notNull().default("user"),
}, (t) => [
  check("users_role_check", sql`${t.role} IN ('user', 'admin')`),
]);

// Bonus 7: there is no sessions table any more. A login returns a signed JWT, and the
// server checks it with the secret instead of looking a row up.

export const TASK_STATUSES = ["todo", "in-progress", "done"] as const;
export const TASK_PRIORITIES = ["low", "medium", "high"] as const;

// A task belongs to exactly one user. Every query on it filters by userId.
export const tasks = sqliteTable("tasks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull().references(() => users.id),
  title: text("title").notNull(),
  // Own fields: an optional longer note and an optional due date (YYYY-MM-DD).
  notes: text("notes"),
  dueDate: text("due_date"),
  status: text("status", { enum: TASK_STATUSES }).notNull().default("todo"),
  priority: text("priority", { enum: TASK_PRIORITIES }).notNull().default("medium"),
  createdAt: integer("created_at").notNull().default(sql`(strftime('%s','now'))`),
  // Bonus 14: when the task became done (null while it is not), so old done tasks can
  // be purged by the time they were finished, not by the time they were created.
  completedAt: integer("completed_at"),
  // Bonus 2: a deleted task keeps its row; deletedAt says when it was deleted.
  deletedAt: integer("deleted_at"),
  // Bonus 12: the generated file name under UPLOAD_DIR (never the user's file name)
  // and its content type. Both null while there is no attachment.
  attachmentPath: text("attachment_path"),
  attachmentType: text("attachment_type"),
}, (t) => [
  // The database refuses a wrong value even if a query skipped Zod.
  check("tasks_status_check", sql`${t.status} IN ('todo', 'in-progress', 'done')`),
  check("tasks_priority_check", sql`${t.priority} IN ('low', 'medium', 'high')`),
  // Bonus 4: every task query starts with "WHERE user_id = ?", the list may add
  // "AND status = ?" and sorts by created_at. With all three in the index the rows come
  // out already sorted. See scripts/explain.ts for the plans before and after.
  index("idx_tasks_user_status").on(t.userId, t.status, t.createdAt),
]);

export type Task = typeof tasks.$inferSelect;
