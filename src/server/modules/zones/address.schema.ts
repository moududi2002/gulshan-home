import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

const fields = {
  zone: z.string().regex(/^[A-Z0-9_]{2,40}$/),
  label: optionalText(40),
  recipientName: text(80),
  /** Any common Bangladeshi mobile format; stored as +8801XXXXXXXXX. */
  recipientPhone: z.string().trim().min(10).max(20),
  road: text(120),
  house: text(60),
  flat: optionalText(30),
  floor: optionalText(20),
  landmark: optionalText(120),
  deliveryNote: optionalText(300),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  isDefault: z.boolean().optional(),
};

const pinTogether = (v: { lat?: number | null; lng?: number | null }) => (v.lat == null) === (v.lng == null);

export const addressCreateInput = z
  .strictObject(fields)
  .refine(pinTogether, { message: "lat and lng go together", path: ["lat"] });
export type AddressCreateInput = z.infer<typeof addressCreateInput>;

export const addressUpdateInput = z
  .strictObject(fields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, "nothing to update")
  .refine(pinTogether, { message: "lat and lng go together", path: ["lat"] });
export type AddressUpdateInput = z.infer<typeof addressUpdateInput>;

export const locateQuery = z.strictObject({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});
