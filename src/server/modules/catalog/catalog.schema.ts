import { z } from "zod";

const slug = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "lowercase letters, digits and single hyphens");
const name = z.string().trim().min(1).max(120);
const description = z.string().trim().max(4000);
const pricePaisa = z.number().int().min(1).max(100_000_000); // up to ৳10,00,000
/** Remote images only over HTTPS. Direct uploads come with the file-upload work in Phase 6. */
const imageUrl = z
  .url({ protocol: /^https$/ })
  .max(2048)
  .refine((u) => !/["'<>\s]/.test(u), "invalid characters");
const sortOrder = z.number().int().min(0).max(100_000);

// ---------- public queries ----------

/** Search text: trimmed, collapsed whitespace, 2–60 chars. */
const searchText = z
  .string()
  .transform((s) => s.trim().replace(/\s+/g, " "))
  .pipe(z.string().min(2).max(60));

export const productListQuery = z.strictObject({
  category: slug.optional(),
  q: searchText.optional(),
  zone: z
    .string()
    .regex(/^[A-Z0-9_]{2,40}$/)
    .optional(),
  page: z.coerce.number().int().min(1).max(100).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(24),
});
export type ProductListQuery = z.infer<typeof productListQuery>;

export const zoneQuery = z.strictObject({
  zone: z
    .string()
    .regex(/^[A-Z0-9_]{2,40}$/)
    .optional(),
});

export const adminProductListQuery = z.strictObject({
  category: slug.optional(),
  q: searchText.optional(),
  status: z.enum(["active", "inactive", "all"]).default("all"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type AdminProductListQuery = z.infer<typeof adminProductListQuery>;

// ---------- admin writes ----------

// Note: update schemas are built from fields WITHOUT defaults, so a PATCH never
// silently resets a field the caller did not send.
const categoryFields = {
  parentId: z.uuid().nullable(),
  slug,
  nameEn: name,
  nameBn: name,
  descriptionEn: description.nullable(),
  imageUrl: imageUrl.nullable(),
  sortOrder,
  isActive: z.boolean(),
};

export const categoryCreateInput = z.strictObject({
  ...categoryFields,
  parentId: categoryFields.parentId.default(null),
  descriptionEn: categoryFields.descriptionEn.optional(),
  imageUrl: categoryFields.imageUrl.optional(),
  sortOrder: sortOrder.optional(),
  isActive: z.boolean().optional(),
});

export const categoryUpdateInput = z
  .strictObject(categoryFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, "nothing to update");
export type CategoryCreateInput = z.infer<typeof categoryCreateInput>;
export type CategoryUpdateInput = z.infer<typeof categoryUpdateInput>;

const variantFields = {
  sku: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
  label: z.string().trim().min(1).max(60),
  soldBy: z.enum(["unit", "weight"]),
  netQty: z.number().int().min(1).max(1_000_000),
  unit: z.enum(["g", "kg", "ml", "l", "pc", "pack"]),
  barcode: z
    .string()
    .trim()
    .regex(/^[0-9]{8,14}$/)
    .nullable()
    .optional(),
  pricePaisa,
  compareAtPaisa: pricePaisa.nullable().optional(),
  maxPerOrder: z.number().int().min(1).max(999).optional(),
  isRegulated: z.boolean().optional(),
  isActive: z.boolean().optional(),
  sortOrder: sortOrder.optional(),
};

const compareAboveprice = (v: { pricePaisa?: number; compareAtPaisa?: number | null }) =>
  v.compareAtPaisa == null || v.pricePaisa == null || v.compareAtPaisa > v.pricePaisa;

export const variantCreateInput = z
  .strictObject({ ...variantFields, soldBy: variantFields.soldBy.default("unit") })
  .refine(compareAboveprice, {
    message: "compareAtPaisa must be above pricePaisa",
    path: ["compareAtPaisa"],
  });
export type VariantCreateInput = z.infer<typeof variantCreateInput>;

export const variantUpdateInput = z
  .strictObject(variantFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, "nothing to update")
  .refine(compareAboveprice, {
    message: "compareAtPaisa must be above pricePaisa",
    path: ["compareAtPaisa"],
  });
export type VariantUpdateInput = z.infer<typeof variantUpdateInput>;

export const imageCreateInput = z.strictObject({
  url: imageUrl,
  altEn: z.string().trim().min(1).max(200),
  sourceCredit: z.string().trim().max(200).nullable().optional(),
  sortOrder: sortOrder.optional(),
});
export type ImageCreateInput = z.infer<typeof imageCreateInput>;

const productFields = {
  categoryId: z.uuid(),
  brandId: z.uuid().nullable().optional(),
  slug,
  nameEn: name,
  nameBn: name,
  descriptionEn: description.nullable().optional(),
  descriptionBn: description.nullable().optional(),
  searchTerms: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  isActive: z.boolean().optional(),
};

export const productCreateInput = z.strictObject({
  ...productFields,
  variants: z.array(variantCreateInput).min(1).max(20),
  images: z.array(imageCreateInput).max(10).optional(),
});
export type ProductCreateInput = z.infer<typeof productCreateInput>;

export const productUpdateInput = z
  .strictObject(productFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, "nothing to update");
export type ProductUpdateInput = z.infer<typeof productUpdateInput>;

export const idParam = z.uuid();
export const slugParam = slug;
