import { describe, expect, it } from "vitest";
import { maskPhone, normalizeBdPhone } from "./phone";

describe("normalizeBdPhone", () => {
  it.each([
    ["01712345678", "+8801712345678"],
    ["01712-345678", "+8801712345678"],
    ["+880 1712 345678", "+8801712345678"],
    ["8801912345678", "+8801912345678"],
    ["1312345678", "+8801312345678"],
    ["০১৭১২৩৪৫৬৭৮", "+8801712345678"],
  ])("normalizes %s", (input, expected) => {
    expect(normalizeBdPhone(input)).toBe(expected);
  });

  it.each(["01212345678", "0171234567", "017123456789", "+447911123456", "abc", "", "+880171234567x"])(
    "rejects %s",
    (input) => {
      expect(normalizeBdPhone(input)).toBeNull();
    },
  );
});

describe("maskPhone", () => {
  it("shows only the operator prefix and last 3 digits", () => {
    expect(maskPhone("+8801712345678")).toBe("01XXX-XXX678");
  });
});
