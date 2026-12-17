import { describe, expect, it } from "vitest";
import { redact } from "./audit";

describe("redact", () => {
  it("hides secrets at any depth and keeps other fields", () => {
    expect(
      redact({ phone: "+8801712345678", code: "123456", nested: { tokenHash: "abc", ok: 1 }, list: [1] }),
    ).toEqual({
      phone: "+8801712345678",
      code: "[redacted]",
      nested: { tokenHash: "[redacted]", ok: 1 },
      list: [1],
    });
  });
});
