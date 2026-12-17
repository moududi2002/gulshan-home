import type { sessionSurface } from "../db/schema";

export type Surface = (typeof sessionSurface.enumValues)[number];

/** Login OTP rules (security skill: auth-otp-sessions.md). */
export const OTP_POLICY = {
  digits: 6,
  ttlSeconds: 5 * 60,
  maxAttempts: 5,
  resendCooldownSeconds: 60,
  maxPerPhonePerHour: 5,
  maxPerPhonePerDay: 10,
  maxSendsPerIpPerHour: 20,
  maxVerifiesPerIpPer15Min: 10,
} as const;

const HOUR = 3600;
const DAY = 24 * HOUR;

/** Idle and absolute session lifetimes per surface, in seconds. */
export const SESSION_POLICY: Record<Surface, { idleSeconds: number; absoluteSeconds: number }> = {
  shop: { idleSeconds: 30 * DAY, absoluteSeconds: 90 * DAY },
  rider: { idleSeconds: 24 * HOUR, absoluteSeconds: 7 * DAY },
  store: { idleSeconds: 12 * HOUR, absoluteSeconds: 7 * DAY },
  ops: { idleSeconds: 12 * HOUR, absoluteSeconds: 7 * DAY },
  support: { idleSeconds: 12 * HOUR, absoluteSeconds: 7 * DAY },
  admin: { idleSeconds: 8 * HOUR, absoluteSeconds: 24 * HOUR },
};

/** last_seen_at is refreshed at most this often, to avoid a write on every request. */
export const SESSION_TOUCH_INTERVAL_SECONDS = 5 * 60;

export const SESSION_COOKIE = "__Host-gh_session";
