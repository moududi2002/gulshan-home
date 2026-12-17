import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

describe("safeNext", () => {
  it("keeps same-site paths", () => {
    expect(safeNext("/checkout")).toBe("/checkout");
    expect(safeNext(["/account/orders?x=1"])).toBe("/account/orders?x=1");
  });
  it("rejects other sites and odd input", () => {
    for (const bad of [
      "https://evil.test",
      "//evil.test",
      "/\\evil.test",
      "checkout",
      "",
      "/a\nb",
      undefined,
    ]) {
      expect(safeNext(bad)).toBe("/account");
    }
  });
});
