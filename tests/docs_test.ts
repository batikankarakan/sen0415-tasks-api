// STUDENT NAME, STUDENT NUMBER
// Bonus 8: OpenAPI document and docs page.
import { assert, assertEquals } from "@std/assert";
import { freshApp } from "./helpers.ts";

Deno.test("/openapi.json lists every route with its failures and the Bearer scheme", async () => {
  const app = await freshApp();
  const res = await app.request("/openapi.json");
  assertEquals(res.status, 200);
  const doc = await res.json();

  const routes = Object.entries(doc.paths).flatMap(([path, ops]) =>
    Object.keys(ops as object).map((m) => `${m.toUpperCase()} ${path}`)
  );
  for (
    const r of [
      "POST /auth/register",
      "POST /auth/login",
      "GET /api/tasks",
      "POST /api/tasks",
      "GET /api/tasks/{id}",
      "PUT /api/tasks/{id}",
      "DELETE /api/tasks/{id}",
    ]
  ) assert(routes.includes(r), `missing ${r}`);

  assertEquals(doc.components.securitySchemes.Bearer.scheme, "bearer");
  const put = doc.paths["/api/tasks/{id}"].put;
  assertEquals(Object.keys(put.responses).sort(), ["200", "400", "401", "404"]);
  assertEquals(put.security, [{ Bearer: [] }]);
  // the request body schema is the one the route validates with
  assertEquals(
    doc.components.schemas.TaskBody.properties.status.enum,
    ["todo", "in-progress", "done"],
  );
});

Deno.test("/docs serves the Swagger UI page", async () => {
  const app = await freshApp();
  const res = await app.request("/docs");
  assertEquals(res.status, 200);
  const html = await res.text();
  assert(html.includes("swagger-ui"));
  assert(html.includes("/openapi.json"));
});
