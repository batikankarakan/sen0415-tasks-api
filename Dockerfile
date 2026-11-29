# Batıkan Karakan, 1700002010
# Bonus 17: the API in a container; the database, KV and uploads live on a volume (/data).
FROM denoland/deno:2.9.8

WORKDIR /app

# Dependencies first: this layer is only rebuilt when deno.json or deno.lock change,
# so a code change does not download the packages again.
COPY deno.json deno.lock ./
COPY src/schema.ts src/schema.ts
RUN deno install --frozen

COPY src ./src
COPY drizzle ./drizzle
RUN deno cache --frozen src/main.ts

RUN mkdir /data && chown deno:deno /data
USER deno

ENV APP_ENV=production \
    PORT=8000 \
    DATABASE_URL=file:/data/tasks.db \
    KV_PATH=/data/kv.sqlite \
    UPLOAD_DIR=/data/uploads
VOLUME /data
EXPOSE 8000

# Uses PORT, because a platform (Render) may choose another port than 8000.
HEALTHCHECK --interval=30s --timeout=3s CMD ["deno", "eval", "const r = await fetch(`http://localhost:${Deno.env.get('PORT')}/healthz`); if (!r.ok) Deno.exit(1);"]

# Each permission is named instead of -A:
#   --allow-net          listen on PORT (and answer requests)
#   --allow-env          read the configuration (src/config.ts reads all of it once)
#   --allow-read         the migrations in /app/drizzle, the database and uploads in /data
#   --allow-write=/data  only the volume: database, WAL files, KV and uploads
#   --allow-ffi          libSQL is a native library loaded through FFI
#   --allow-sys          libSQL asks the OS for its platform when it loads
CMD ["run", "--allow-net", "--allow-env", "--allow-read", "--allow-write=/data", "--allow-ffi", "--allow-sys", "src/main.ts"]
