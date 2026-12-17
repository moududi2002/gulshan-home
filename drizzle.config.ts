import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

// Local development reads .env.local; CI and production pass real environment variables.
if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema/index.ts",
  out: "./drizzle",
  // Migrations run with the owner role (DDL rights). The app itself uses DATABASE_URL.
  dbCredentials: { url: process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL ?? "" },
  strict: true,
  verbose: true,
});
