import { describe, expect, it } from "vitest";
import { generateNumericCode, hmacSha256, randomToken, safeEqualHex, sha256 } from "./crypto";

describe("auth crypto helpers", () => {
  it("generates zero-padded numeric codes of the right length", () => {
    for (let i = 0; i < 500; i++) expect(generateNumericCode(6)).toMatch(/^\d{6}$/);
    expect(generateNumericCode(4)).toMatch(/^\d{4}$/);
  });

  it("generates long random tokens", () => {
    const t = randomToken();
    expect(t.length).toBeGreaterThanOrEqual(43);
    expect(randomToken()).not.toBe(t);
  });

  it("peppers OTP hashes", () => {
    expect(hmacSha256("123456", "a".repeat(32))).not.toBe(hmacSha256("123456", "b".repeat(32)));
  });

  it("compares digests safely", () => {
    const h = sha256("x");
    expect(safeEqualHex(h, sha256("x"))).toBe(true);
    expect(safeEqualHex(h, sha256("y"))).toBe(false);
    expect(safeEqualHex(h, "")).toBe(false);
  });
});
