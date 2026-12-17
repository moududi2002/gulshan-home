/**
 * Delivery slot windows. Dhaka is UTC+6 all year (no daylight saving), so local wall-clock
 * times convert to UTC with a fixed offset.
 */
const DHAKA_OFFSET_MS = 6 * 3600_000;

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** UTC instant of 00:00 Asia/Dhaka on the local day that is `addDays` after `now`'s local day. */
export function dhakaDayStart(now: Date, addDays = 0): Date {
  const local = new Date(now.getTime() + DHAKA_OFFSET_MS);
  const midnightLocalAsUtc = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate() + addDays,
  );
  return new Date(midnightLocalAsUtc - DHAKA_OFFSET_MS);
}

/** Slot windows for one local day, from `open` until the last full slot before `close`. */
export function slotWindows(
  dayStart: Date,
  hours: { open: string; close: string },
  slotMinutes: number,
): { startsAt: Date; endsAt: Date }[] {
  const out: { startsAt: Date; endsAt: Date }[] = [];
  const close = minutesOf(hours.close);
  for (let m = minutesOf(hours.open); m + slotMinutes <= close; m += slotMinutes) {
    out.push({
      startsAt: new Date(dayStart.getTime() + m * 60_000),
      endsAt: new Date(dayStart.getTime() + (m + slotMinutes) * 60_000),
    });
  }
  return out;
}

/** A slot can still be booked if it starts at least `cutoffMinutes` from now. */
export function isBookable(startsAt: Date, now: Date, cutoffMinutes: number): boolean {
  return startsAt.getTime() - now.getTime() >= cutoffMinutes * 60_000;
}
