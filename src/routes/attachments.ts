// STUDENT NAME, STUDENT NUMBER
// Bonus 12: attach an image to a task and download it again.
import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { eq } from "drizzle-orm";
import { join } from "@std/path";
import type { Env } from "../auth.ts";
import type { Services } from "../app.ts";
import { errors, fail } from "../http.ts";
import { live, publicTask } from "../queries.ts";
import { tasks } from "../schema.ts";
import { IdParams, json, Task } from "../schemas.ts";

export const MAX_BYTES = 1_000_000;

/** What we accept, with the first bytes every such file starts with. */
const TYPES: Record<string, { ext: string; magic: number[] }> = {
  "image/png": { ext: "png", magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  "image/jpeg": { ext: "jpg", magic: [0xff, 0xd8, 0xff] },
};

const security = [{ Bearer: [] }];

const upload = createRoute({
  method: "post",
  path: "/api/tasks/{id}/attachment",
  tags: ["attachments"],
  security,
  summary: "Attach a PNG or JPEG of at most 1 MB (replaces an earlier one)",
  // Stop reading a body that is clearly too big before it is all in memory.
  // The multipart framing adds a few hundred bytes, hence the margin.
  middleware: [
    bodyLimit({ maxSize: MAX_BYTES + 10_000, onError: (c) => fail(c, 413, "too large") }),
  ] as const,
  request: {
    params: IdParams,
    body: {
      required: true,
      content: {
        "multipart/form-data": {
          schema: z.object({
            // Checked by hand below, to answer 400, 413 or 415 instead of one 400.
            file: z.unknown().openapi({ type: "string", format: "binary" }),
          }),
        },
      },
    },
  },
  responses: {
    200: json(Task, "the task, now with attachmentType"),
    ...errors(400, 401, 404, 413, 415),
  },
});

const download = createRoute({
  method: "get",
  path: "/api/tasks/{id}/attachment",
  tags: ["attachments"],
  security,
  summary: "Download the attachment of one of my tasks",
  request: { params: IdParams },
  responses: {
    200: {
      description: "the image bytes",
      content: {
        "image/png": { schema: z.string().openapi({ format: "binary" }) },
        "image/jpeg": { schema: z.string().openapi({ format: "binary" }) },
      },
    },
    ...errors(401, 404),
  },
});

const startsWith = (bytes: Uint8Array, magic: number[]) =>
  magic.every((b, i) => bytes[i] === b);

export function attachmentRoutes(app: OpenAPIHono<Env>, s: Services) {
  const dir = s.config.UPLOAD_DIR;

  app.openapi(upload, async (c) => {
    const { id } = c.req.valid("param");
    const userId = c.get("userId");
    const { file } = c.req.valid("form");

    if (!(file instanceof File)) {
      return fail(c, 400, "file required", [{
        path: ["file"],
        message: "send a file field",
      }]);
    }
    if (file.size > MAX_BYTES) return fail(c, 413, "too large");
    const type = TYPES[file.type];
    const bytes = new Uint8Array(await file.arrayBuffer());
    // The content-type is what the client claims. The first bytes are what it is.
    if (!type || !startsWith(bytes, type.magic)) {
      return fail(c, 415, "type not allowed", [{
        path: ["file"],
        message: "only PNG and JPEG images",
      }]);
    }

    const [existing] = await s.db.use(({ db }) =>
      db.select({ attachmentPath: tasks.attachmentPath }).from(tasks)
        .where(live(userId, eq(tasks.id, id)))
    );
    if (!existing) return fail(c, 404, "task not found");

    // A generated name: the user's file name never reaches the disk (no "../../etc").
    const name = `${crypto.randomUUID()}.${type.ext}`;
    await Deno.mkdir(dir, { recursive: true });
    await Deno.writeFile(join(dir, name), bytes);

    const [task] = await s.db.use(({ db }) =>
      db.update(tasks).set({ attachmentPath: name, attachmentType: file.type })
        .where(live(userId, eq(tasks.id, id)))
        .returning(publicTask)
    );
    if (existing.attachmentPath) {
      await Deno.remove(join(dir, existing.attachmentPath)).catch(() => {}); // the old one
    }
    await s.cache.drop(userId, id);
    s.hub.publish(userId, { type: "task.updated", task });
    return c.json(task, 200);
  });

  app.openapi(download, async (c) => {
    const { id } = c.req.valid("param");
    const [row] = await s.db.use(({ db }) =>
      db.select({ path: tasks.attachmentPath, type: tasks.attachmentType }).from(tasks)
        .where(live(c.get("userId"), eq(tasks.id, id)))
    );
    if (!row?.path || !row.type) return fail(c, 404, "attachment not found");
    const bytes = await Deno.readFile(join(dir, row.path));
    return c.body(bytes, 200, {
      "content-type": row.type,
      "cache-control": "private, max-age=60",
    });
  });
}
