import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/** Opaque random token (256 bits), URL-safe. Used for session cookies. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** SHA-256 hex. Session tokens are high-entropy, so a plain hash is enough to store them. */
export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** HMAC-SHA256 hex with a server-side pepper. Used for low-entropy secrets such as OTP codes. */
export function hmacSha256(value: string, pepper: string): string {
  return createHmac("sha256", pepper).update(value).digest("hex");
}

/** Constant-time comparison of two hex digests. */
export function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
}

/** Numeric code from a CSPRNG, zero-padded (e.g. 6 digits for login OTP). */
export function generateNumericCode(digits = 6): string {
  return String(randomInt(0, 10 ** digits)).padStart(digits, "0");
}
