import { z } from "zod";

/**
 * Server-only environment, validated once at startup. Never import this from client components.
 * Secrets stay in the environment; nothing here is exposed to the browser.
 */
const databaseEnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine((v) => /^postgres(ql)?:\/\//.test(v), "DATABASE_URL must be a postgres:// URL"),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
});

/** Only the database settings: lets scripts (migrate, seed) run without app secrets. */
export function databaseEnv(): z.infer<typeof databaseEnvSchema> {
  const parsed = databaseEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(
      `Invalid database environment: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`,
    );
  }
  return parsed.data;
}

const serverEnvSchema = databaseEnvSchema.extend({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** Public origin of the site; state-changing requests must come from it (CSRF defence). */
  NEXT_PUBLIC_SITE_URL: z.url().default("http://localhost:3000"),
  /** Secret pepper for OTP hashes (HMAC-SHA256). At least 32 random characters. */
  OTP_PEPPER: z.string().min(32, "OTP_PEPPER must be at least 32 characters"),
  /** Set to "true" only behind Nginx, which sets X-Real-IP. Otherwise client IP headers are ignored. */
  TRUST_PROXY: z.enum(["true", "false"]).default("false"),
  /** SMS gateway. "console" prints codes and works only in development with DEV_OTP_LOG=true. */
  SMS_PROVIDER: z.enum(["none", "console"]).default("none"),
  DEV_OTP_LOG: z.enum(["true", "false"]).default("false"),
  /** 32 random bytes, base64. Encrypts staff TOTP secrets. Required for staff two-factor. */
  TOTP_ENC_KEY: z.string().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // Report which variables are wrong, never their values.
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid server environment: ${fields}`);
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.DEV_OTP_LOG === "true") {
    throw new Error("Invalid server environment: DEV_OTP_LOG must not be enabled in production");
  }
  cached = parsed.data;
  return cached;
}

/** Test helper: forget the cached environment so changed process.env values are re-read. */
export function resetServerEnvCache() {
  cached = undefined;
}
