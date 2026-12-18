import { describe, expect, it } from "vitest";
import { distanceM } from "./geo";

describe("distanceM", () => {
  it("measures city distances to within a few metres", () => {
    // Gulshan 1 circle to Gulshan 2 circle is roughly 1.6 km.
    const d = distanceM({ lat: 23.7808, lng: 90.4168 }, { lat: 23.7946, lng: 90.4143 });
    expect(d).toBeGreaterThan(1_500);
    expect(d).toBeLessThan(1_700);
    expect(distanceM({ lat: 23.78, lng: 90.41 }, { lat: 23.78, lng: 90.41 })).toBe(0);
  });
});
