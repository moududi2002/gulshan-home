import { z } from "zod";

export const createRefundInput = z.strictObject({
  amountPaisa: z.number().int().min(1).max(100_000_000),
  reason: z.string().trim().min(3).max(500),
  /** Client-made key so a double click opens one refund. */
  idempotencyKey: z.string().trim().min(8).max(100),
});
export const rejectRefundInput = z.strictObject({ reason: z.string().trim().min(3).max(500) });
export const completeRefundInput = z.strictObject({
  /** Cash receipt number or the transfer's transaction id. */
  reference: z.string().trim().min(3).max(100),
});
export const refundListQuery = z.strictObject({
  status: z.enum(["requested", "approved", "processing", "succeeded", "failed", "rejected"]).optional(),
  orderId: z.uuid().optional(),
});
