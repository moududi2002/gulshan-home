import type { PeakWindow } from "../../db/schema/finance";

export type RiderPayRule = {
  id: string;
  basePerDeliveryPaisa: number;
  distanceIncludedM: number;
  distanceRatePerKmPaisa: number;
  peakWindows: PeakWindow[];
  peakBonusPaisa: number;
};

export type RiderEarningBreakdown = {
  payRuleId: string;
  basePaisa: number;
  distanceM: number | null;
  extraKmCharged: number;
  distancePaisa: number;
  peakApplied: boolean;
  peakPaisa: number;
  bonusPaisa: number;
  totalPaisa: number;
  deliveredAtLocal: string;
};

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

/** Day key and "HH:MM" of an instant in Asia/Dhaka (UTC+6, no DST). */
export function dhakaLocal(at: Date): { day: (typeof DAY_KEYS)[number]; hhmm: string } {
  const shifted = new Date(at.getTime() + 6 * 3600_000);
  const hh = String(shifted.getUTCHours()).padStart(2, "0");
  const mm = String(shifted.getUTCMinutes()).padStart(2, "0");
  return { day: DAY_KEYS[shifted.getUTCDay()], hhmm: `${hh}:${mm}` };
}

export function isPeak(windows: PeakWindow[], at: Date): boolean {
  const { day, hhmm } = dhakaLocal(at);
  return windows.some((w) => w.days.includes(day) && hhmm >= w.start && hhmm < w.end);
}

/**
 * Rider pay for one completed delivery: base + distance allowance (per started km beyond
 * the included distance) + peak bonus + any manual bonus. Pure; all amounts from the rule.
 */
export function computeRiderEarning(
  rule: RiderPayRule,
  input: { distanceM: number | null; deliveredAt: Date; bonusPaisa?: number },
): RiderEarningBreakdown {
  const bonus = input.bonusPaisa ?? 0;
  if (!Number.isSafeInteger(bonus) || bonus < 0)
    throw new RangeError("bonusPaisa must be a non-negative integer");
  if (input.distanceM !== null && (!Number.isInteger(input.distanceM) || input.distanceM < 0)) {
    throw new RangeError("distanceM must be a non-negative integer");
  }
  const extraM = input.distanceM === null ? 0 : Math.max(0, input.distanceM - rule.distanceIncludedM);
  const extraKm = Math.ceil(extraM / 1000);
  const distancePaisa = extraKm * rule.distanceRatePerKmPaisa;
  const peakApplied = rule.peakBonusPaisa > 0 && isPeak(rule.peakWindows, input.deliveredAt);
  const peakPaisa = peakApplied ? rule.peakBonusPaisa : 0;
  const local = dhakaLocal(input.deliveredAt);
  return {
    payRuleId: rule.id,
    basePaisa: rule.basePerDeliveryPaisa,
    distanceM: input.distanceM,
    extraKmCharged: extraKm,
    distancePaisa,
    peakApplied,
    peakPaisa,
    bonusPaisa: bonus,
    totalPaisa: rule.basePerDeliveryPaisa + distancePaisa + peakPaisa + bonus,
    deliveredAtLocal: `${local.day} ${local.hhmm} Asia/Dhaka`,
  };
}
