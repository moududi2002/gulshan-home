import { z } from "zod";

export const pickInput = z.discriminatedUnion("result", [
  z.strictObject({
    result: z.literal("picked"),
    finalWeightG: z.number().int().min(1).max(100_000).optional(),
  }),
  z.strictObject({ result: z.literal("not_found") }),
]);

export const rejectInput = z.strictObject({ reason: z.string().trim().min(3).max(300) });
export const readyInput = z.strictObject({ bagCount: z.number().int().min(1).max(50) });
export const removeLineInput = z.strictObject({ reason: z.string().trim().min(3).max(300) });
export const storeQueueQuery = z.strictObject({
  status: z
    .enum(["pending", "accepted", "rejected", "preparing", "ready", "picked_up", "cancelled"])
    .optional(),
});

export const proposeInput = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("replacement"),
    variantId: z.uuid(),
    quantity: z.number().int().min(1).max(999),
    note: z.string().trim().max(300).optional(),
  }),
  z.strictObject({
    kind: z.literal("price_change"),
    unitPricePaisa: z.number().int().min(1).max(100_000_000),
    note: z.string().trim().max(300).optional(),
  }),
]);
export const customerDecisionInput = z.strictObject({ accept: z.boolean() });
export const staffDecisionInput = z.strictObject({
  accept: z.boolean(),
  /** What the customer said on the phone. */
  note: z.string().trim().min(3).max(300),
});
