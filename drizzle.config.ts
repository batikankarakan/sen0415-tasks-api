// Batıkan Karakan, 1700002010
// Bonus 1: Drizzle Kit reads schema.ts and writes SQL migrations into drizzle/.
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: "file:./tasks.db" },
});
