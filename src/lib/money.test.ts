import { describe, expect, it } from "vitest";
import { discountPercent, formatPaisa } from "./money";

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

describe("discountPercent", () => {
  it("rounds down to a whole percent", () => {
    expect(discountPercent(30000, 25500)).toBe(15);
    expect(discountPercent(9900, 6600)).toBe(33);
  });

  it("returns 0 when there is no discount", () => {
    expect(discountPercent(10000, 10000)).toBe(0);
    expect(discountPercent(10000, 12000)).toBe(0);
    expect(discountPercent(0, 0)).toBe(0);
  });

  it("rejects non-integer amounts", () => {
    expect(() => discountPercent(100.5, 50)).toThrow(TypeError);
  });
});
