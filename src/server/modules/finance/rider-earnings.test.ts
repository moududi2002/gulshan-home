import { describe, expect, it } from "vitest";
import { computeRiderEarning, dhakaLocal, isPeak, type RiderPayRule } from "./rider-earnings";

const RULE: RiderPayRule = {
  id: "r1",
  basePerDeliveryPaisa: 3_000,
  distanceIncludedM: 2_000,
  distanceRatePerKmPaisa: 1_000,
  peakWindows: [{ days: ["fri", "sat"], start: "18:00", end: "21:00" }],
  peakBonusPaisa: 1_500,
};

describe("rider earnings", () => {
  it("pays ৳30 base with no distance or peak", () => {
    const e = computeRiderEarning(
      { ...RULE, distanceRatePerKmPaisa: 0, peakBonusPaisa: 0 },
      {
        distanceM: 5_000,
        deliveredAt: new Date("2026-12-18T13:00:00Z"),
      },
    );
    expect(e.totalPaisa).toBe(3_000);
  });

  it("adds the allowance per started km beyond the included distance", () => {
    const at = new Date("2026-12-16T06:00:00Z"); // Wednesday noon in Dhaka
    expect(computeRiderEarning(RULE, { distanceM: 2_000, deliveredAt: at }).distancePaisa).toBe(0);
    expect(computeRiderEarning(RULE, { distanceM: 2_001, deliveredAt: at }).distancePaisa).toBe(1_000);
    expect(computeRiderEarning(RULE, { distanceM: 4_500, deliveredAt: at }).distancePaisa).toBe(3_000);
    expect(computeRiderEarning(RULE, { distanceM: null, deliveredAt: at }).distancePaisa).toBe(0);
  });

  it("applies the peak bonus in Asia/Dhaka time", () => {
    // Friday 2026-12-18 19:30 in Dhaka = 13:30 UTC.
    const peak = new Date("2026-12-18T13:30:00Z");
    expect(dhakaLocal(peak)).toEqual({ day: "fri", hhmm: "19:30" });
    expect(isPeak(RULE.peakWindows, peak)).toBe(true);
    expect(isPeak(RULE.peakWindows, new Date("2026-12-18T15:00:00Z"))).toBe(false); // 21:00, end exclusive
    const e = computeRiderEarning(RULE, { distanceM: 3_000, deliveredAt: peak, bonusPaisa: 500 });
    expect(e).toMatchObject({
      basePaisa: 3_000,
      distancePaisa: 1_000,
      peakPaisa: 1_500,
      bonusPaisa: 500,
      totalPaisa: 6_000,
    });
  });

  it("rejects invalid inputs", () => {
    const at = new Date();
    expect(() => computeRiderEarning(RULE, { distanceM: -1, deliveredAt: at })).toThrow(RangeError);
    expect(() => computeRiderEarning(RULE, { distanceM: 10, deliveredAt: at, bonusPaisa: 1.5 })).toThrow(
      RangeError,
    );
  });
});
