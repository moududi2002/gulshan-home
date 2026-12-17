import { z } from "zod";

const paisa = z.number().int().min(0).max(100_000_000); // up to ৳10,00,000
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const common = {
  effectiveFrom: z.iso.datetime({ offset: true }).optional(),
  reason: z.string().trim().min(3).max(500),
};

export const zonePricingInput = z.strictObject({
  zoneId: z.uuid(),
  deliveryFeePaisa: paisa,
  freeDeliveryMinSubtotalPaisa: paisa.nullable(),
  smallOrderBelowSubtotalPaisa: paisa.min(1).nullable(),
  smallOrderFeePaisa: paisa,
  minOrderSubtotalPaisa: paisa,
  codMaxOrderTotalPaisa: paisa.min(1).nullable(),
  ...common,
});

export const riderPayInput = z.strictObject({
  zoneId: z.uuid().nullable(),
  basePerDeliveryPaisa: paisa,
  distanceIncludedM: z.number().int().min(0).max(100_000),
  distanceRatePerKmPaisa: paisa,
  peakWindows: z
    .array(
      z
        .strictObject({
          days: z.array(z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])).min(1),
          start: hhmm,
          end: hhmm,
        })
        .refine((w) => w.start < w.end, "start must be before end"),
    )
    .max(14),
  peakBonusPaisa: paisa,
  ...common,
});

export const refundPolicyInput = z.strictObject({
  approvalThresholdPaisa: paisa,
  ...common,
});
