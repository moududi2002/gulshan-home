import { eq } from "drizzle-orm";
import { z } from "zod";
import type { DbOrTx } from "../../db/client";
import { systemSettings } from "../../db/schema";
import { AppError } from "../../http/errors";

/**
 * Typed readers for `system_settings` rows. Values are validated on every read so a bad
 * edit in the admin panel fails loudly instead of silently changing behaviour.
 */
const SCHEMAS = {
  payments: z.object({
    enabledMethods: z.array(z.enum(["cod", "bkash", "nagad", "sslcommerz", "paystation"])).min(1),
    codRoundToTaka: z.boolean(),
    /** Who bears the gateway's charge: the business, or the customer on top of the total. */
    gatewayChargePaidBy: z.enum(["merchant", "customer"]).default("merchant"),
  }),
  operating_hours: z.object({
    timezone: z.literal("Asia/Dhaka"),
    open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  }),
  delivery_modes: z.object({
    scheduledSlotMinutes: z.number().int().min(15).max(240),
    slotCutoffMinutes: z
      .number()
      .int()
      .min(0)
      .max(24 * 60),
    asapEnabled: z.boolean(),
    asapTargetMinutes: z.number().int().min(10).max(240),
    slotCapacityPerZone: z.number().int().min(1).max(500),
    bookingDaysAhead: z.number().int().min(1).max(14),
    /** Rider phones send their position at most this often while delivering. */
    trackingIntervalSeconds: z.number().int().min(5).max(300).default(15),
    /** Rider positions are deleted this many days after the delivery ends (privacy). */
    trackingRetentionDays: z.number().int().min(1).max(90).default(7),
  }),
  sourcing: z.object({ maxStoresPerOrder: z.number().int().min(1).max(10) }),
  sla_timers: z.object({
    storeAcceptMinutes: z.number().int().min(1).max(240),
    pickingMinutes: z.number().int().min(1).max(240),
    riderPickupMinutes: z.number().int().min(1).max(240),
    onlinePaymentPendingMinutes: z.number().int().min(1).max(240),
  }),
  fulfilment_pricing: z.object({ feeAdjustment: z.enum(["never_increase", "recompute"]) }),
  substitution: z.object({
    approvalTimeoutMinutes: z.number().int().min(1).max(120),
    bestMatchMaxPriceIncreasePct: z.number().min(0).max(100),
    weightTolerancePct: z.number().min(0).max(100),
  }),
  cart: z.object({
    maxLines: z.number().int().min(1).max(200),
    guestCartDays: z.number().int().min(1).max(90),
  }),
} as const;

export type SettingKey = keyof typeof SCHEMAS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SCHEMAS)[K]>;

export async function getSetting<K extends SettingKey>(db: DbOrTx, key: K): Promise<SettingValue<K>> {
  const [row] = await db
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, key));
  const parsed = row ? SCHEMAS[key].safeParse(row.value) : null;
  if (!parsed?.success) {
    console.error(`system setting "${key}" is missing or invalid`);
    throw new AppError("service_unavailable", "This feature is not configured yet.");
  }
  return parsed.data as SettingValue<K>;
}
