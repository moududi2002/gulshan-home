import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Integration tests against a real PostgreSQL 16 database.
 * TEST_DATABASE_URL must point to a throwaway database: the global setup drops and
 * recreates its `public` schema, then applies every migration.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.db.test.ts"],
    environment: "node",
    globalSetup: ["./src/server/db/test/global-setup.ts"],
    setupFiles: ["./src/server/db/test/setup-env.ts"],
    // One database, so test files run one after another.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
