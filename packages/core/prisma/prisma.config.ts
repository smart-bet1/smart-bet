import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma 7 does not read .env itself. Variables already set in the shell or CI win.
const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);
const url = process.env.DATABASE_URL;

export default defineConfig({
  schema: "schema.prisma",
  migrations: { path: "migrations" },
  // `prisma generate` needs no database, so a fresh install works without DATABASE_URL.
  ...(url ? { datasource: { url } } : {}),
});
