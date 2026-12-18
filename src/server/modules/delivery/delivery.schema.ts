import { z } from "zod";

export const assignRiderInput = z.strictObject({ riderId: z.uuid() });
export const ridersQuery = z.strictObject({ zoneId: z.uuid() });
export const codListQuery = z.strictObject({
  status: z.enum(["collected", "reconciled", "disputed"]).optional(),
});
export const reconcileInput = z.strictObject({
  discrepancyReason: z.string().trim().min(3).max(500).optional(),
  dispute: z.boolean().optional(),
});
export const riderListQuery = z.strictObject({ scope: z.enum(["active", "history"]).optional() });
export const deliverInput = z.strictObject({
  code: z.string().regex(/^\d{4}$/, "Enter the 4-digit code"),
  collectedPaisa: z.number().int().min(0).max(100_000_000).optional(),
  distanceM: z.number().int().min(0).max(100_000).optional(),
});
export const failInput = z.strictObject({
  reason: z.enum(["customer_unreachable", "wrong_address", "refused", "other"]),
  note: z.string().trim().min(3).max(500).optional(),
});
export const availabilityInput = z.strictObject({ status: z.enum(["available", "offline"]) });
