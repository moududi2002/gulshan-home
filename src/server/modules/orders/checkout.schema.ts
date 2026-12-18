import { z } from "zod";

export const checkoutInput = z
  .strictObject({
    addressId: z.uuid(),
    deliveryType: z.enum(["scheduled", "asap"]),
    slotId: z.uuid().nullable().optional(),
    paymentMethod: z.enum(["cod", "bkash", "nagad", "sslcommerz", "paystation"]),
    customerNote: z.string().trim().max(500).nullable().optional(),
    /** One coupon per order; checked again on the server. */
    couponCode: z.string().trim().min(1).max(30).nullable().optional(),
    /**
     * The total the customer saw and agreed to. If the server total differs (price, fee or
     * stock changed), no order is created and the new total is returned for confirmation.
     */
    expectedTotalPaisa: z.number().int().min(0).max(100_000_000),
    /** Client-generated per checkout attempt; a retry with the same key returns the same order. */
    idempotencyKey: z.uuid(),
  })
  .refine((v) => (v.deliveryType === "scheduled") === (v.slotId != null), {
    message: "slotId is required for scheduled delivery and not allowed for ASAP",
    path: ["slotId"],
  });
export type CheckoutInput = z.infer<typeof checkoutInput>;
