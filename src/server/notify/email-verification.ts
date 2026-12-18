import { eq } from "drizzle-orm";
import { hmacSha256, safeEqualHex, sha256 } from "../auth/crypto";
import type { Database } from "../db/client";
import { pgErrorOf } from "../db/errors";
import { users } from "../db/schema";
import { serverEnv } from "../env";
import { AppError } from "../http/errors";
import { consumeRateLimit } from "../http/rate-limit";
import { queueEmail } from "./email";

/**
 * A customer adds an email by clicking a link sent to it. Nothing is stored until then, so a
 * typo or someone else's address never receives receipts and never blocks its real owner.
 * The link is signed (HMAC with the server pepper), names the account, and expires in 24 hours.
 */

const TTL_MS = 24 * 3_600_000;
const key = () => `${serverEnv().OTP_PEPPER}:email-verify`;

export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

export function makeEmailToken(userId: string, email: string, now = new Date()): string {
  const body = Buffer.from(JSON.stringify({ u: userId, e: email, x: now.getTime() + TTL_MS })).toString(
    "base64url",
  );
  return `${body}.${hmacSha256(body, key())}`;
}

export function readEmailToken(token: string, now = new Date()): { userId: string; email: string } | null {
  const [body, mac] = token.split(".");
  if (!body || !mac || !/^[0-9a-f]{64}$/.test(mac) || !safeEqualHex(mac, hmacSha256(body, key())))
    return null;
  try {
    const { u, e, x } = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Record<
      string,
      unknown
    >;
    if (typeof u !== "string" || typeof e !== "string" || typeof x !== "number" || x < now.getTime())
      return null;
    return { userId: u, email: e };
  } catch {
    return null;
  }
}

export async function requestEmailVerification(
  db: Database,
  userId: string,
  rawEmail: string,
  now = new Date(),
) {
  const email = normalizeEmail(rawEmail);
  await consumeRateLimit(db, { key: `email-verify:${userId}`, limit: 5, windowSeconds: 3600 }, now);
  const link = new URL("/account/verify-email", serverEnv().NEXT_PUBLIC_SITE_URL);
  link.searchParams.set("token", makeEmailToken(userId, email, now));
  await queueEmail(db, {
    userId,
    recipient: email,
    templateKey: "verify_email",
    payload: { link: link.toString() },
    dedupeKey: `verify_email:${userId}:${sha256(email)}:${Math.floor(now.getTime() / 60_000)}`,
  });
}

/** Saves the email if the link is valid and was made for the signed-in account. */
export async function confirmEmail(db: Database, userId: string, token: string, now = new Date()) {
  const t = readEmailToken(token, now);
  if (!t || t.userId !== userId)
    throw new AppError("invalid_or_expired", "This link is not valid or has expired. Ask for a new one.");
  try {
    await db.update(users).set({ email: t.email }).where(eq(users.id, userId));
  } catch (err) {
    if (pgErrorOf(err)?.constraint === "users_email_lower_uq")
      throw new AppError("conflict", "This email is already used by another account.");
    throw err;
  }
  return { email: t.email };
}
