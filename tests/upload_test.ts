// STUDENT NAME, STUDENT NUMBER
// Bonus 12: file upload.
import { assertEquals } from "@std/assert";
import { type App, freshApp, login, makeTask } from "./helpers.ts";

// A real 1x1 PNG.
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ),
  (ch) => ch.charCodeAt(0),
);

function upload(app: App, token: string, id: number, file?: File) {
  const form = new FormData();
  if (file) form.append("file", file);
  else form.append("note", "no file here");
  return app.request(`/api/tasks/${id}/attachment`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: form,
  });
}

Deno.test("upload a PNG and download the same bytes with the right content-type", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const task = await makeTask(app, token, { title: "with picture" });

  const res = await upload(
    app,
    token,
    task.id,
    new File([PNG], "a.png", { type: "image/png" }),
  );
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.attachmentType, "image/png");
  assertEquals(body.attachmentPath, undefined); // the name on disk stays private

  const files = [...Deno.readDirSync(app.config.UPLOAD_DIR)].map((e) => e.name);
  assertEquals(files.length, 1);
  assertEquals(files[0].includes("a.png"), false); // a generated name, not the user's

  const dl = await app.request(`/api/tasks/${task.id}/attachment`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assertEquals(dl.status, 200);
  assertEquals(dl.headers.get("content-type"), "image/png");
  assertEquals(new Uint8Array(await dl.arrayBuffer()), PNG);
});

Deno.test("no file field, or a text field instead of a file, is 400", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const task = await makeTask(app, token, { title: "t" });

  const missing = await upload(app, token, task.id); // caught by the Zod schema
  assertEquals(missing.status, 400);
  assertEquals((await missing.json()).issues[0].path, ["file"]);

  const form = new FormData();
  form.append("file", "just text"); // present, but not a File: caught by our check
  const text = await app.request(`/api/tasks/${task.id}/attachment`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: form,
  });
  assertEquals(text.status, 400);
  assertEquals((await text.json()).error, "file required");
});

Deno.test("a file over 1 MB is 413", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const task = await makeTask(app, token, { title: "t" });
  const big = new Uint8Array(1_000_001);
  big.set(PNG);
  const res = await upload(
    app,
    token,
    task.id,
    new File([big], "big.png", { type: "image/png" }),
  );
  assertEquals(res.status, 413);
  assertEquals((await res.json()).error, "too large");
});

Deno.test("a text file, or a text file that claims to be a PNG, is 415", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const task = await makeTask(app, token, { title: "t" });
  const text = new File(["hello"], "a.txt", { type: "text/plain" });
  assertEquals((await upload(app, token, task.id, text)).status, 415);
  const liar = new File(["hello"], "a.png", { type: "image/png" });
  assertEquals((await upload(app, token, task.id, liar)).status, 415);
});

Deno.test("another user cannot upload to or download my attachment", async () => {
  const app = await freshApp();
  const a = await login(app, "a@example.com");
  const b = await login(app, "b@example.com");
  const task = await makeTask(app, a, { title: "t" });
  await upload(app, a, task.id, new File([PNG], "a.png", { type: "image/png" }));

  const dl = await app.request(`/api/tasks/${task.id}/attachment`, {
    headers: { authorization: `Bearer ${b}` },
  });
  assertEquals(dl.status, 404);
  const up = await upload(
    app,
    b,
    task.id,
    new File([PNG], "b.png", { type: "image/png" }),
  );
  assertEquals(up.status, 404);
});
