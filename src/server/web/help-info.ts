import { asc, eq } from "drizzle-orm";
import { cache } from "react";
import type { Database } from "../db/client";
import { serviceZones } from "../db/schema";
import { getRefundPolicyAt, getZonePricingAt } from "../modules/finance/config.service";
import { livePaymentMethods } from "../modules/orders/checkout.service";
import { getBusinessProfile, getSetting } from "../modules/settings/settings.service";
import { clockLabel } from "./site-info";

export type ZoneFacts = {
  name: string;
  deliveryFeePaisa: number;
  freeDeliveryFromPaisa: number | null;
  smallOrderFeePaisa: number;
  smallOrderBelowPaisa: number | null;
  minOrderPaisa: number;
  codMaxPaisa: number | null;
};

/**
 * Everything the About, FAQ, Privacy and Terms pages state as fact, read from the same
 * settings and versioned price rules that checkout uses. Pages never hard-code fees, limits
 * or hours, so they stay true when an admin changes a value.
 */
export const getHelpFacts = cache(async (db: Database, now = new Date()) => {
  const zoneRows = await db
    .select({ id: serviceZones.id, name: serviceZones.nameEn })
    .from(serviceZones)
    .where(eq(serviceZones.isActive, true))
    .orderBy(asc(serviceZones.sortOrder), asc(serviceZones.code));

  const [hours, modes, substitution, payments, refundPolicy, business, ...pricing] = await Promise.all([
    getSetting(db, "operating_hours"),
    getSetting(db, "delivery_modes"),
    getSetting(db, "substitution"),
    getSetting(db, "payments"),
    getRefundPolicyAt(db, now),
    getBusinessProfile(db),
    ...zoneRows.map((z) => getZonePricingAt(db, z.id, now)),
  ]);

  const zones: ZoneFacts[] = zoneRows.flatMap((z, i) => {
    const p = pricing[i];
    if (!p) return [];
    return [
      {
        name: z.name,
        deliveryFeePaisa: p.deliveryFeePaisa,
        freeDeliveryFromPaisa: p.freeDeliveryMinSubtotalPaisa,
        smallOrderFeePaisa: p.smallOrderFeePaisa,
        smallOrderBelowPaisa: p.smallOrderBelowSubtotalPaisa,
        minOrderPaisa: p.minOrderSubtotalPaisa,
        codMaxPaisa: p.codMaxOrderTotalPaisa,
      },
    ];
  });

  const live = livePaymentMethods();
  const methods = payments.enabledMethods.filter((m) => live.has(m));

  return {
    business,
    zones,
    areas: zoneRows.map((z) => z.name),
    hoursLabel: `${clockLabel(hours.open)} – ${clockLabel(hours.close)}`,
    slotMinutes: modes.scheduledSlotMinutes,
    asapEnabled: modes.asapEnabled,
    asapTargetMinutes: modes.asapTargetMinutes,
    bookingDaysAhead: modes.bookingDaysAhead,
    trackingRetentionDays: modes.trackingRetentionDays,
    approvalTimeoutMinutes: substitution.approvalTimeoutMinutes,
    bestMatchMaxPriceIncreasePct: substitution.bestMatchMaxPriceIncreasePct,
    codOffered: methods.includes("cod"),
    onlineOffered: methods.includes("paystation"),
    refundApprovalAbovePaisa: refundPolicy?.approvalThresholdPaisa ?? null,
  };
});

export type HelpFacts = Awaited<ReturnType<typeof getHelpFacts>>;

/** True when every zone has the same value (then pages say it once instead of per area). */
export function sameForAll<T>(zones: ZoneFacts[], pick: (z: ZoneFacts) => T): boolean {
  return zones.every((z) => pick(z) === pick(zones[0]));
}
