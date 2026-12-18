import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests (ADR 0023). They run against `next dev` because sign-in codes are only
 * printed to the server log in development (SMS_PROVIDER=console). The database is a
 * throwaway one: run `pnpm e2e:prepare` first (pnpm e2e does both).
 *
 * Nothing here is a real secret: the pepper and key below exist only for this test database.
 */
if (!process.env.E2E_DATABASE_URL && existsSync(".env.e2e.local")) process.loadEnvFile(".env.e2e.local");

const PORT = Number(process.env.E2E_PORT ?? 3200);
export const E2E_BASE_URL = `http://localhost:${PORT}`;
export const SERVER_LOG = "e2e/.output/server.log";

export default defineConfig({
  testDir: "e2e",
  outputDir: "e2e/.output/results",
  // One shared database and per-phone sign-in limits: run tests one at a time.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never", outputFolder: "e2e/.output/report" }]]
    : "list",
  use: {
    baseURL: E2E_BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
    timezoneId: "Asia/Dhaka",
    locale: "en-GB",
  },
  // Customer journeys run on a phone-sized screen (most customers order from a phone);
  // the responsive spec checks the other widths itself.
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `mkdir -p e2e/.output && pnpm exec next dev --port ${PORT} > ${SERVER_LOG} 2>&1`,
    url: `${E2E_BASE_URL}/api/v1/catalog/categories`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
      MIGRATION_DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
      NEXT_PUBLIC_SITE_URL: E2E_BASE_URL,
      OTP_PEPPER: "e2e-only-pepper-not-a-secret-000000000000",
      TOTP_ENC_KEY: "ZTJlLW9ubHkta2V5LW5vdC1hLXNlY3JldC0wMDAwMDA=",
      SMS_PROVIDER: "console",
      DEV_OTP_LOG: "true",
      EMAIL_PROVIDER: "none",
      PAYSTATION_MODE: "",
      GOOGLE_MAPS_BROWSER_KEY: "",
    },
  },
});
