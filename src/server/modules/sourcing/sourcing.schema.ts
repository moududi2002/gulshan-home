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
