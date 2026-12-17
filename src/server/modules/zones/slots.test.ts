import { describe, expect, it } from "vitest";
import { dhakaDayStart, isBookable, slotWindows } from "./slots";

describe("delivery slots", () => {
  it("finds the Dhaka local day start", () => {
    // 2026-12-17 20:30 UTC is 2026-12-18 02:30 in Dhaka.
    expect(dhakaDayStart(new Date("2026-12-17T20:30:00Z")).toISOString()).toBe("2026-12-17T18:00:00.000Z");
    expect(dhakaDayStart(new Date("2026-12-17T10:00:00Z")).toISOString()).toBe("2026-12-16T18:00:00.000Z");
    expect(dhakaDayStart(new Date("2026-12-31T19:00:00Z"), 1).toISOString()).toBe("2027-01-01T18:00:00.000Z");
  });

  it("creates hourly windows from opening to closing time", () => {
    const day = dhakaDayStart(new Date("2026-12-17T10:00:00Z"));
    const w = slotWindows(day, { open: "08:00", close: "22:00" }, 60);
    expect(w).toHaveLength(14);
    expect(w[0].startsAt.toISOString()).toBe("2026-12-17T02:00:00.000Z"); // 08:00 Dhaka
    expect(w.at(-1)!.endsAt.toISOString()).toBe("2026-12-17T16:00:00.000Z"); // 22:00 Dhaka
    expect(slotWindows(day, { open: "08:00", close: "09:30" }, 60)).toHaveLength(1);
  });

  it("closes a slot at the cutoff", () => {
    const start = new Date("2026-12-17T10:00:00Z");
    expect(isBookable(start, new Date("2026-12-17T09:15:00Z"), 45)).toBe(true);
    expect(isBookable(start, new Date("2026-12-17T09:15:01Z"), 45)).toBe(false);
  });
});
