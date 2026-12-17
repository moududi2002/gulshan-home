import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  decryptSecret,
  encryptSecret,
  generateTotpSecret,
  otpauthUri,
  stepAt,
  totpAt,
  verifyTotp,
} from "./totp";

// RFC 6238 Appendix B test secret ("12345678901234567890"), SHA-1, truncated to 6 digits.
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("TOTP", () => {
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ])("matches the RFC 6238 vector at t=%i", (t, expected) => {
    expect(totpAt(RFC_SECRET, Math.floor(t / 30))).toBe(expected);
  });

  it("round-trips base32", () => {
    const buf = randomBytes(20);
    expect(base32Decode(base32Encode(buf)).equals(buf)).toBe(true);
    expect(generateTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });

  it("accepts ±1 step of drift and nothing more", () => {
    const now = new Date("2026-12-18T10:00:15Z");
    const s = stepAt(now);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, s), now)).toBe(s);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, s - 1), now)).toBe(s - 1);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, s + 1), now)).toBe(s + 1);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, s - 2), now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, "12345", now)).toBeNull();
  });

  it("encrypts secrets with authenticated encryption", () => {
    const key = randomBytes(32).toString("base64");
    const enc = encryptSecret("SECRET", key);
    expect(enc).not.toContain("SECRET");
    expect(decryptSecret(enc, key)).toBe("SECRET");
    const tampered = enc.slice(0, -2) + (enc.endsWith("A") ? "BB" : "AA");
    expect(() => decryptSecret(tampered, key)).toThrow();
    expect(() => decryptSecret(enc, randomBytes(32).toString("base64"))).toThrow();
  });

  it("builds an authenticator URI", () => {
    expect(otpauthUri("ABC", "01XXX-XXX678")).toBe(
      "otpauth://totp/Gulshan%20Home%3A01XXX-XXX678?secret=ABC&issuer=Gulshan%20Home&algorithm=SHA1&digits=6&period=30",
    );
  });
});
