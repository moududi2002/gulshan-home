import { z } from "zod";

export const cartItemInput = z.strictObject({
  variantId: z.uuid(),
  /** 0 removes the line. The per-item limit is checked on the server. */
  quantity: z.number().int().min(0).max(999),
  substitutionPreference: z.enum(["best_match", "specific_item", "no_substitute", "call_me"]).optional(),
  substituteVariantId: z.uuid().nullable().optional(),
});
export type CartItemInput = z.infer<typeof cartItemInput>;

export const cartZoneInput = z.strictObject({
  zone: z.string().regex(/^[A-Z0-9_]{2,40}$/),
});
