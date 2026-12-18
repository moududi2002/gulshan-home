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

/** An empty value (`KEY=` in an env file) counts as not set. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), schema.optional());

const serverEnvSchema = databaseEnvSchema.extend({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** Public origin of the site; state-changing requests must come from it (CSRF defence). */
  NEXT_PUBLIC_SITE_URL: z.url().default("http://localhost:3000"),
  /** Secret pepper for OTP hashes (HMAC-SHA256). At least 32 random characters. */
  OTP_PEPPER: z.string().min(32, "OTP_PEPPER must be at least 32 characters"),
  /** Set to "true" only behind Nginx, which sets X-Real-IP. Otherwise client IP headers are ignored. */
  TRUST_PROXY: z.enum(["true", "false"]).default("false"),
  /**
   * SMS gateway. "zend" sends through ZendSMS (needs ZENDSMS_API_KEY and ZENDSMS_SENDER_ID).
   * "console" prints messages and works only in development with DEV_OTP_LOG=true.
   */
  SMS_PROVIDER: z.enum(["none", "console", "zend"]).default("none"),
  ZENDSMS_API_KEY: optional(z.string().min(1)),
  ZENDSMS_SENDER_ID: optional(z.string().min(1)),
  ZENDSMS_BASE_URL: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.url().default("https://api.zendsms.com"),
  ),
  /**
   * PayStation online payments. Unset = the method is not offered. "sandbox" uses the test
   * gateway (refused in production, so no test payment can ever complete a real order).
   */
  PAYSTATION_MODE: optional(z.enum(["sandbox", "live"])),
  PAYSTATION_MERCHANT_ID: optional(z.string().min(1)),
  PAYSTATION_PASSWORD: optional(z.string().min(1)),
  /**
   * Email through an SMTP mailbox (e.g. the hosting provider's). "none" = no email is sent.
   * Port 465 uses TLS from the start; 587 upgrades with STARTTLS. TLS is always required.
   */
  EMAIL_PROVIDER: z.enum(["none", "smtp"]).default("none"),
  SMTP_HOST: optional(z.string().min(1)),
  SMTP_PORT: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.coerce.number().int().min(1).max(65535).default(465),
  ),
  SMTP_USER: optional(z.string().min(1)),
  SMTP_PASSWORD: optional(z.string().min(1)),
  /** Sender shown to customers, e.g. "Gulshan Home <orders@example.com>". */
  EMAIL_FROM: optional(z.string().min(3)),
  /** Where operations alerts go (late payments, amount mismatches). Optional. */
  STAFF_ALERT_EMAIL: optional(z.email()),
  /**
   * Google Maps browser key (Maps JavaScript API). Public by design: restrict it in Google
   * Cloud to this site's domain and to the Maps JavaScript API. Unset = no in-page maps.
   */
  GOOGLE_MAPS_BROWSER_KEY: optional(z.string().min(10)),
  /** Google Cloud map id (needed for markers). Unset = Google's DEMO_MAP_ID, fine for testing only. */
  GOOGLE_MAPS_MAP_ID: optional(z.string().min(1)),
  /** Map start point "lat,lng" when an area has no drawn boundary (e.g. 23.7925,90.4078). */
  MAP_DEFAULT_CENTER: optional(z.string().regex(/^-?\d{1,2}(\.\d+)?,-?\d{1,3}(\.\d+)?$/)),
  /** Sent as cust_email (required by PayStation) when the customer has no email on file. */
  PAYSTATION_DEFAULT_EMAIL: optional(z.email()),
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
  const e = parsed.data;
  if (e.SMS_PROVIDER === "zend" && (!e.ZENDSMS_API_KEY || !e.ZENDSMS_SENDER_ID)) {
    throw new Error(
      "Invalid server environment: SMS_PROVIDER=zend needs ZENDSMS_API_KEY and ZENDSMS_SENDER_ID",
    );
  }
  if (
    e.PAYSTATION_MODE &&
    (!e.PAYSTATION_MERCHANT_ID || !e.PAYSTATION_PASSWORD || !e.PAYSTATION_DEFAULT_EMAIL)
  ) {
    throw new Error(
      "Invalid server environment: PAYSTATION_MODE needs PAYSTATION_MERCHANT_ID, PAYSTATION_PASSWORD and PAYSTATION_DEFAULT_EMAIL",
    );
  }
  if (e.EMAIL_PROVIDER === "smtp" && (!e.SMTP_HOST || !e.SMTP_USER || !e.SMTP_PASSWORD || !e.EMAIL_FROM)) {
    throw new Error(
      "Invalid server environment: EMAIL_PROVIDER=smtp needs SMTP_HOST, SMTP_USER, SMTP_PASSWORD and EMAIL_FROM",
    );
  }
  if (e.NODE_ENV === "production" && e.PAYSTATION_MODE === "sandbox") {
    throw new Error("Invalid server environment: PAYSTATION_MODE=sandbox must not be used in production");
  }
  cached = e;
  return cached;
}

/** Test helper: forget the cached environment so changed process.env values are re-read. */
export function resetServerEnvCache() {
  cached = undefined;
}
