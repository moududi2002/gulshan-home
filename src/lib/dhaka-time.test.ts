import { describe, expect, it } from "vitest";
import { dhakaDayKey, formatDateTime, formatTime, formatWindow } from "./dhaka-time";

describe("dhaka-time", () => {
  it("shows Dhaka time (UTC+6) regardless of the server zone", () => {
    expect(formatTime("2026-12-18T02:00:00Z")).toBe("8:00 am");
    expect(formatTime("2026-12-18T12:30:00Z")).toBe("6:30 pm");
  });
  it("uses the Dhaka calendar day near midnight UTC", () => {
    expect(dhakaDayKey("2026-12-17T19:00:00Z")).toBe("2026-12-18");
    expect(formatDateTime("2026-12-17T19:00:00Z")).toBe("Fri 18 Dec, 1:00 am");
  });
  it("formats a slot window", () => {
    expect(formatWindow("2026-12-18T03:00:00Z", "2026-12-18T04:00:00Z")).toBe("9:00 am – 10:00 am");
  });
});
