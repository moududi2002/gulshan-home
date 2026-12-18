import { z } from "zod";

const code = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{3,30}$/, "Use 3–30 letters, digits, - or _");

const terms = {
  description: z.string().trim().max(300).nullable().optional(),
  minOrderPaisa: z.number().int().min(0).max(100_000_000).optional(),
  maxDiscountPaisa: z.number().int().min(1).max(100_000_000).nullable().optional(),
  usageLimitTotal: z.number().int().min(1).max(1_000_000).nullable().optional(),
  usageLimitPerUser: z.number().int().min(1).max(100).optional(),
  firstOrderOnly: z.boolean().optional(),
  /** List the code on the public Offers page. */
  showOnOffers: z.boolean().optional(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  /** Zone codes; empty or missing = every zone. */
  zones: z
    .array(z.string().regex(/^[A-Z0-9_]{2,40}$/))
    .max(50)
    .optional(),
};

export const createCouponInput = z
  .discriminatedUnion("type", [
    z.strictObject({
      code,
      type: z.literal("flat"),
      amountPaisa: z.number().int().min(1).max(100_000_000),
      ...terms,
    }),
    z.strictObject({
      code,
      type: z.literal("percent"),
      percentBps: z.number().int().min(1).max(10_000),
      ...terms,
    }),
    z.strictObject({ code, type: z.literal("free_delivery"), ...terms }),
  ])
  .refine((v) => v.endsAt > v.startsAt, { message: "endsAt must be after startsAt", path: ["endsAt"] });
export type CreateCouponInput = z.infer<typeof createCouponInput>;

/** Terms customers may already rely on stay fixed; these can change. */
export const updateCouponInput = z
  .strictObject({
    description: z.string().trim().max(300).nullable(),
    endsAt: z.coerce.date(),
    isActive: z.boolean(),
    showOnOffers: z.boolean(),
    usageLimitTotal: z.number().int().min(1).max(1_000_000).nullable(),
  })
  .partial();

export const couponListQuery = z.strictObject({
  active: z.enum(["true", "false"]).optional(),
  q: z.string().trim().max(30).optional(),
});

export const couponCheckInput = z.strictObject({ code: z.string().trim().min(1).max(30) });
