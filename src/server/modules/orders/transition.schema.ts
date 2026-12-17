import { z } from "zod";
import { orderStatus } from "../../db/schema";

export const customerCancelInput = z.strictObject({
  reason: z.string().trim().max(300).nullable().optional(),
  expectedVersion: z.number().int().min(0).optional(),
});

export const opsTransitionInput = z.strictObject({
  to: z.enum(orderStatus.enumValues),
  reason: z.string().trim().max(500).nullable().optional(),
  expectedVersion: z.number().int().min(0),
  /** Ops-manager override for exceptional cases; needs `order:override_status` and a reason. */
  override: z.boolean().optional(),
});

export const opsOrderListQuery = z.strictObject({
  status: z.enum(orderStatus.enumValues).optional(),
  zone: z
    .string()
    .regex(/^[A-Z0-9_]{2,40}$/)
    .optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type OpsOrderListQuery = z.infer<typeof opsOrderListQuery>;
