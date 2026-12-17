import { existsSync } from "node:fs";

// Runs in every database test worker before test files are imported.
if (!process.env.TEST_DATABASE_URL && existsSync(".env.test.local")) {
  process.loadEnvFile(".env.test.local");
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.OTP_PEPPER ??= "test-pepper-0123456789-0123456789-abcdef";
process.env.NEXT_PUBLIC_SITE_URL = "https://gulshanhome.test";
process.env.SMS_PROVIDER = "none";
process.env.TRUST_PROXY = "true";
process.env.TOTP_ENC_KEY ??= Buffer.alloc(32, 7).toString("base64");
