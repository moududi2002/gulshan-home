import { cache } from "react";
import type { Database } from "../db/client";
import { getSetting } from "../modules/settings/settings.service";
import { listZones } from "../modules/zones/zones.service";

/** "08:00" → "8 am", "22:30" → "10:30 pm" */
export function clockLabel(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${String(m).padStart(2, "0")} ${suffix}` : `${h12} ${suffix}`;
}

/** Service areas and opening hours, from the zones table and business settings. */
export const getSiteInfo = cache(async (db: Database) => {
  const [zones, hours] = await Promise.all([listZones(db), getSetting(db, "operating_hours")]);
  const areas = zones.map((z) => z.nameEn);
  const hoursLabel = `${clockLabel(hours.open)} – ${clockLabel(hours.close)}`;
  return {
    zones,
    areas,
    hoursLabel,
    announcement: areas.length ? `Now delivering to ${joinAnd(areas)}, every day ${hoursLabel}` : undefined,
  };
});

export function joinAnd(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}
