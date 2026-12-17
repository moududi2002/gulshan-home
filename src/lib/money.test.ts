import { describe, expect, it } from "vitest";
import { formatPaisa } from "./money";

describe("formatPaisa", () => {
  it("formats whole taka without decimals", () => {
    expect(formatPaisa(8500)).toBe("৳85");
    expect(formatPaisa(125000)).toBe("৳1,250");
    expect(formatPaisa(0)).toBe("৳0");
  });

  it("shows two decimals only when paisa is non-zero", () => {
    expect(formatPaisa(1250)).toBe("৳12.50");
    expect(formatPaisa(1205)).toBe("৳12.05");
  });

  it("formats large and negative amounts", () => {
    expect(formatPaisa(123456789)).toBe("৳1,234,567.89");
    expect(formatPaisa(-5000)).toBe("−৳50");
  });

  it("rejects non-integer input", () => {
    expect(() => formatPaisa(12.5)).toThrow(TypeError);
    expect(() => formatPaisa(Number.NaN)).toThrow(TypeError);
  });
});
