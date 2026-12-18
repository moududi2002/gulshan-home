import { describe, expect, it } from "vitest";
import { clockLabel, joinAnd } from "./site-info";

describe("site info labels", () => {
  it("formats opening hours", () => {
    expect(clockLabel("08:00")).toBe("8 am");
    expect(clockLabel("22:00")).toBe("10 pm");
    expect(clockLabel("12:30")).toBe("12:30 pm");
    expect(clockLabel("00:00")).toBe("12 am");
  });
  it("joins area names", () => {
    expect(joinAnd(["Gulshan 1", "Gulshan 2", "Banani"])).toBe("Gulshan 1, Gulshan 2 and Banani");
    expect(joinAnd(["Banani"])).toBe("Banani");
  });
});
