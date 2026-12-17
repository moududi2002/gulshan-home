/** Dates and times shown to customers, always in Dhaka time whatever the server's zone. */
const TZ = "Asia/Dhaka";

const timeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const dayFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  weekday: "short",
  day: "numeric",
  month: "short",
});
const keyFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const toDate = (v: Date | string) => (typeof v === "string" ? new Date(v) : v);

/** "8:00 am" */
export function formatTime(v: Date | string): string {
  return timeFmt.format(toDate(v)).replace(/\s?(AM|PM)$/i, (m) => ` ${m.trim().toLowerCase()}`);
}

/** "Fri 18 Dec" */
export function formatDay(v: Date | string): string {
  return dayFmt.format(toDate(v));
}

/** "Fri 18 Dec, 8:00 am" */
export function formatDateTime(v: Date | string): string {
  return `${formatDay(v)}, ${formatTime(v)}`;
}

/** Calendar day in Dhaka as YYYY-MM-DD, for grouping slots by day. */
export function dhakaDayKey(v: Date | string): string {
  return keyFmt.format(toDate(v));
}

/** "8:00 am – 9:00 am" */
export function formatWindow(start: Date | string, end: Date | string): string {
  return `${formatTime(start)} – ${formatTime(end)}`;
}
