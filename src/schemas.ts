// STUDENT NAME, STUDENT NUMBER
// Every Zod schema in one place: the routes validate with them and /openapi.json is built
// from them (Bonus 8), so the docs cannot drift away from what is really checked.
import { z } from "@hono/zod-openapi";
import { ROLES, TASK_PRIORITIES, TASK_STATUSES } from "./schema.ts";

export const Credentials = z.object({
  // Emails are compared case-insensitively: "A@x.com" and "a@x.com" are one account.
  email: z.email().trim().toLowerCase().openapi({ example: "ayse@example.com" }),
  // bcrypt ignores everything after 72 bytes.
  password: z.string().min(8, "password must have at least 8 characters").max(72)
    .openapi({ example: "secret123" }),
}).openapi("Credentials");

// POST and PUT share this shape. PUT replaces the task, so a missing optional field
// falls back to its default, exactly as on create.
export const TaskBody = z.object({
  title: z.string().trim().min(1, "title is required").max(100)
    .openapi({ example: "Finish assignment 5" }),
  status: z.enum(TASK_STATUSES).default("todo"),
  priority: z.enum(TASK_PRIORITIES).default("medium"),
  notes: z.string().max(500).nullable().default(null),
  dueDate: z.iso.date().nullable().default(null).openapi({ example: "2026-12-06" }),
}).openapi("TaskBody");

export const ListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(TASK_STATUSES).optional(),
});

export const IdParams = z.object({
  id: z.coerce.number().int().positive()
    .openapi({ param: { name: "id", in: "path" }, example: 1 }),
});

export const Task = z.object({
  id: z.number(),
  userId: z.number(),
  title: z.string(),
  notes: z.string().nullable(),
  dueDate: z.string().nullable(),
  status: z.enum(TASK_STATUSES),
  priority: z.enum(TASK_PRIORITIES),
  createdAt: z.number().openapi({ description: "Unix seconds" }),
  completedAt: z.number().nullable().openapi({ description: "when it became done" }),
  deletedAt: z.number().nullable(),
  attachmentType: z.string().nullable().openapi({ example: "image/png" }),
}).openapi("Task");

export const TaskPage = z.object({
  items: z.array(Task),
  page: z.number(),
  limit: z.number(),
  total: z.number(),
}).openapi("TaskPage");

export const User = z.object({
  id: z.number(),
  email: z.string(),
  role: z.enum(ROLES),
  createdAt: z.number(),
}).openapi("User");

export const Summary = z.object({
  "todo": z.number(),
  "in-progress": z.number(),
  "done": z.number(),
  total: z.number(),
}).openapi("Summary");

export const UserWithCount = z.object({
  id: z.number(),
  email: z.string(),
  role: z.string(),
  tasks: z.number().openapi({ description: "tasks that are not deleted" }),
}).openapi("UserWithCount");

export const Ok = z.object({ ok: z.literal(true) }).openapi("Ok");

export const json = <T extends z.ZodType>(schema: T, description: string) => ({
  description,
  content: { "application/json": { schema } },
});

export const jsonBody = <T extends z.ZodType>(schema: T) => ({
  required: true,
  content: { "application/json": { schema } },
});
