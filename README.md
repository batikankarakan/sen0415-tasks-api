# Tasks API: STUDENT NAME, STUDENT NUMBER

A small REST backend on Deno 2, Hono, Drizzle and SQLite. Users register and log in, and
every user creates, reads, updates and deletes only their own tasks.

## Run it

    cp .env.example .env
    deno task dev        # API on http://localhost:8000 (PORT=8787 deno task dev for another port)
    deno task test       # 19 tests
    deno task check      # type-check
    deno fmt --check && deno lint

## Try it in a browser (given, not graded)

`ui/` is a small React page that calls the API. Start the API first, then:

    deno task ui:install   # once
    deno task ui:dev       # UI on http://localhost:5173

## Design decisions (R8)

### Tables

| table      | columns                                                                                   |
| ---------- | ----------------------------------------------------------------------------------------- |
| `users`    | `id`, `email` (unique, stored lower-case), `password_hash` (bcrypt), `created_at`         |
| `sessions` | `token` (random UUID, primary key), `user_id` → users, `expires_at` (one hour)            |
| `tasks`    | `id`, `user_id` → users, `title`, `notes`, `due_date`, `status`, `priority`, `created_at` |

- `status` is `todo | in-progress | done` (default `todo`), `priority` is
  `low | medium | high` (default `medium`). In `schema.ts` they are Drizzle `enum`
  columns, in `migrate()` they have a `CHECK` constraint, so even a query that skips Zod
  cannot store a wrong value.
- My own extra fields: `notes` (optional, up to 500 characters) and `dueDate` (optional,
  an ISO date `YYYY-MM-DD`, checked with `z.iso.date()`).
- `created_at` uses a SQL default (`strftime('%s','now')`, Unix seconds), so every row
  gets its own time, not the time the server started.

### Routes

| method and path         | token | success                             | failures      |
| ----------------------- | ----- | ----------------------------------- | ------------- |
| `GET /health`           | no    | 200 `{ ok: true }`                  |               |
| `POST /auth/register`   | no    | 201 `{ id, email, createdAt }`      | 400, 409      |
| `POST /auth/login`      | no    | 200 `{ token }`                     | 400, 401      |
| `GET /api/tasks`        | yes   | 200 `{ items, page, limit, total }` | 400, 401      |
| `POST /api/tasks`       | yes   | 201 the task                        | 400, 401      |
| `GET /api/tasks/:id`    | yes   | 200 the task                        | 401, 404      |
| `PUT /api/tasks/:id`    | yes   | 200 the updated task                | 400, 401, 404 |
| `DELETE /api/tasks/:id` | yes   | 200 `{ ok: true }`                  | 401, 404      |

### Why it is built this way

- **One owner filter.** All task queries go through `own(userId, ...)` in `app.ts`, which
  is `and(eq(tasks.userId, userId), ...)`. A route cannot forget the owner because there
  is no other way to build the `where`. All values go through Drizzle's `eq`/`and`, so
  they are bound parameters, never pasted into the SQL string.
- **404, not 403, for another user's task.** A 403 would confirm that task 7 exists and
  belongs to someone else. With 404 the API answers the same for "does not exist" and "not
  yours", so ids leak nothing. A malformed id (`abc`, `0`, `1.5`) is also a 404: no task
  can have that id.
- **The same 401 for a wrong email and a wrong password** (`wrong email or password`), so
  login cannot be used to find out which emails are registered.
- **Emails are trimmed and lower-cased by Zod** before lookup and insert, so
  `Ayse@Example.com` cannot register a second account next to `ayse@example.com`.
- **Password 8 to 72 characters.** bcrypt ignores everything after byte 72, so a longer
  password would give a false sense of security.
- **PUT replaces the task.** POST and PUT share one Zod schema (`TaskBody`). A field left
  out of a PUT goes back to its default (`status` → `todo`, `notes`/`dueDate` → `null`).
  This keeps one schema and one meaning; a partial update would be a `PATCH`.
- **One error shape** for every failure:
  `{ "error": string, "issues": [{ path, message }] }`. `issues` is always present (empty
  when there is nothing field-specific), so a client can always read `body.issues` without
  checking. Broken JSON is turned into a validation error (400) instead of falling into
  `onError` (500).
- **Pagination**: newest first, ordered by `created_at DESC, id DESC`. The id is the
  tie-breaker, because tasks created in the same second have the same `created_at` and the
  order of pages would otherwise not be stable. `total` comes from a second `count()`
  query with the same `where`. Both queries run in parallel with `Promise.all`.
- **requireAuth** (in `auth.ts`) only accepts `Authorization: Bearer <token>` exactly
  (checked with a regular expression), looks the token up with `userIdFromToken`, and
  either answers 401 or stores `userId` on the context. It is attached with
  `app.use("/api/*", requireAuth(db))`.

### Tests

`tests/auth_test.ts` (7), `tests/tasks_test.ts` (11) and `tests/health_test.ts` (1). They
use `app.request()` and a fresh temporary database per test. The helpers `send`, `login`
and `makeTask` are in `tests/helpers.ts`. Required cases and where they are:

| case                    | test                                                            |
| ----------------------- | --------------------------------------------------------------- |
| duplicate email 409     | register with a taken email is 409, also with other capitals    |
| wrong password 401      | wrong password and unknown email give the same 401              |
| missing token 401       | no token, a bad token and a wrong scheme are 401                |
| bad body 400            | register with a bad body ... / a bad task body is 400 ...       |
| another user's task 404 | user B cannot read, change, delete or list user A's task        |
| invalid status 400      | PUT with an invalid status is 400 and leaves the task unchanged |
| pagination              | pagination: 3 tasks, page 2 with limit 2 holds the oldest one   |

## API with curl (R8)

All outputs below are copied from one real run against a fresh database. Port 8000 was
taken on my machine (see the log), so I started the API with `PORT=8787 deno task start`.
The token was saved with:

    TOKEN=$(curl -s -X POST localhost:8787/auth/login -H 'content-type: application/json' \
      -d '{"email":"ayse@example.com","password":"secret123"}' | sed 's/.*"token":"\([^"]*\)".*/\1/')

### GET /health

```
$ curl -s localhost:8787/health
{"ok":true}
```

### POST /auth/register

```
$ curl -s -X POST localhost:8787/auth/register -H 'content-type: application/json' -d '{"email":"ayse@example.com","password":"secret123"}'
{"id":1,"email":"ayse@example.com","createdAt":1795951858}

$ curl -s -X POST localhost:8787/auth/register -H 'content-type: application/json' -d '{"email":"ayse@example.com","password":"secret123"}'
{"error":"email already registered","issues":[{"path":["email"],"message":"taken"}]}

$ curl -s -X POST localhost:8787/auth/register -H 'content-type: application/json' -d '{"email":"not-an-email","password":"123"}'
{"error":"validation failed","issues":[{"path":["email"],"message":"Invalid email address"},{"path":["password"],"message":"password must have at least 8 characters"}]}
```

### POST /auth/login

```
$ curl -s -X POST localhost:8787/auth/login -H 'content-type: application/json' -d '{"email":"ayse@example.com","password":"wrongpass"}'
{"error":"wrong email or password","issues":[]}

$ curl -s -X POST localhost:8787/auth/login -H 'content-type: application/json' -d '{"email":"ayse@example.com","password":"secret123"}'
{"token":"738758ca-bf5a-4950-89c3-48615c12e0f1"}
```

### POST /api/tasks

```
$ curl -s localhost:8787/api/tasks
{"error":"unauthorized","issues":[]}

$ curl -s -X POST localhost:8787/api/tasks -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"title":"Finish assignment 5","priority":"high","dueDate":"2026-12-06"}'
{"id":1,"userId":1,"title":"Finish assignment 5","notes":null,"dueDate":"2026-12-06","status":"todo","priority":"high","createdAt":1795951858}

$ curl -s -X POST localhost:8787/api/tasks -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"title":"Buy groceries","status":"done"}'
{"id":2,"userId":1,"title":"Buy groceries","notes":null,"dueDate":null,"status":"done","priority":"medium","createdAt":1795951858}

$ curl -s -X POST localhost:8787/api/tasks -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"title":"","status":"finished"}'
{"error":"validation failed","issues":[{"path":["title"],"message":"title is required"},{"path":["status"],"message":"Invalid option: expected one of \"todo\"|\"in-progress\"|\"done\""}]}
```

### GET /api/tasks

```
$ curl -s 'localhost:8787/api/tasks' -H "Authorization: Bearer $TOKEN"
{"items":[{"id":2,"userId":1,"title":"Buy groceries","notes":null,"dueDate":null,"status":"done","priority":"medium","createdAt":1795951858},{"id":1,"userId":1,"title":"Finish assignment 5","notes":null,"dueDate":"2026-12-06","status":"todo","priority":"high","createdAt":1795951858}],"page":1,"limit":20,"total":2}

$ curl -s 'localhost:8787/api/tasks?page=1&limit=1&status=done' -H "Authorization: Bearer $TOKEN"
{"items":[{"id":2,"userId":1,"title":"Buy groceries","notes":null,"dueDate":null,"status":"done","priority":"medium","createdAt":1795951858}],"page":1,"limit":1,"total":1}

$ curl -s 'localhost:8787/api/tasks?limit=1000' -H "Authorization: Bearer $TOKEN"
{"error":"validation failed","issues":[{"path":["limit"],"message":"Too big: expected number to be <=100"}]}
```

### GET /api/tasks/:id

```
$ curl -s localhost:8787/api/tasks/1 -H "Authorization: Bearer $TOKEN"
{"id":1,"userId":1,"title":"Finish assignment 5","notes":null,"dueDate":"2026-12-06","status":"todo","priority":"high","createdAt":1795951858}
```

### PUT /api/tasks/:id

```
$ curl -s -X PUT localhost:8787/api/tasks/1 -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"title":"Finish assignment 5","status":"in-progress","priority":"high","notes":"README left"}'
{"id":1,"userId":1,"title":"Finish assignment 5","notes":"README left","dueDate":null,"status":"in-progress","priority":"high","createdAt":1795951858}
```

### DELETE /api/tasks/:id

```
$ curl -s -X DELETE localhost:8787/api/tasks/2 -H "Authorization: Bearer $TOKEN"
{"ok":true}

$ curl -s localhost:8787/api/tasks/2 -H "Authorization: Bearer $TOKEN"
{"error":"task not found","issues":[]}
```

### Unknown route

```
$ curl -s localhost:8787/does-not-exist
{"error":"not found","issues":[]}
```

## My own log (R8)

1. **Deno was not installed.** The first `deno --version` gave
   `zsh: command not found: deno`. I installed it with `brew install deno` and got
   `deno 2.9.8`, newer than the 2.6.3 the handout was tested on.

2. **`deno lint` failed on the untouched starter.** Before I changed anything it reported
   `Found 6 problems`, all
   `error[jsx-button-has-type]: button elements must have a type
   attribute` in
   `ui/src/App.tsx`. The rule is newer than Deno 2.6.3. The UI is given and not graded, so
   I did not edit it; I added `"lint": { "exclude": ["ui/"] }` (and the same for `fmt`) to
   `deno.json`, so the checks only cover my code.

3. **`curl localhost:8000/health` returned an HTML page
   `Redirecting to
   http://localhost:8000/login`**, although my server printed
   `Listening on
   http://0.0.0.0:8000/`. `lsof -iTCP:8000 -sTCP:LISTEN` showed
   `OrbStack ... TCP
   localhost:irdmi (LISTEN)`: a Docker container held
   `127.0.0.1:8000`. Deno could still bind `0.0.0.0:8000`, so there was no "address in
   use" error, but `localhost` went to the more specific `127.0.0.1` socket of the
   container. I did not expect two programs to listen on the same port without an error.

4. **Port 8001 answered `{"detail":"Not Found"}`** to every route, another container (a
   FastAPI app). After this I checked ports with `lsof` first and used `PORT=8787`.

5. **PUT cleared my due date.** In the curl run above the task had
   `"dueDate":"2026-12-06"`, and after the PUT it was `"dueDate":null`, because my PUT
   body did not repeat it and the shared schema defaults it to `null`. This is what "same
   shape as POST" means, so I kept it and documented it as a full replacement (a partial
   update would be `PATCH`), but a client must always send the whole task.

6. **All tasks had the same `createdAt`** (`1795951858`) in the curl run, because they
   were made in the same second and the column stores seconds. Ordering only by
   `created_at` would make the page order random for such tasks, and the pagination test
   could pass or fail by luck. I added `id DESC` as a second sort key.

## Bonuses claimed

None yet.
