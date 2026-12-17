import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, paisa, timestamps, tz } from "./_shared";
import { measureUnit, soldBy } from "./enums";
import { stores } from "./stores";

/** Category tree, max depth 3. */
export const categories = pgTable(
  "categories",
  {
    id: id(),
    parentId: uuid("parent_id").references((): AnyPgColumn => categories.id, {
      onDelete: "restrict",
    }),
    slug: text("slug").notNull(),
    nameEn: text("name_en").notNull(),
    nameBn: text("name_bn").notNull(),
    descriptionEn: text("description_en"),
    imageUrl: text("image_url"),
    depth: smallint("depth").notNull().default(1),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    deletedAt: tz("deleted_at"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("categories_slug_uq").on(t.slug),
    index("categories_parent_idx").on(t.parentId, t.sortOrder),
    check("categories_depth", sql`${t.depth} between 1 and 3`),
    check("categories_root_depth", sql`(${t.parentId} is null) = (${t.depth} = 1)`),
  ],
);

export const brands = pgTable(
  "brands",
  {
    id: id(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    ...timestamps(),
  },
  (t) => [uniqueIndex("brands_slug_uq").on(t.slug)],
);

/** Shared product info. Sellable units are variants. */
export const products = pgTable(
  "products",
  {
    id: id(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    brandId: uuid("brand_id").references(() => brands.id, { onDelete: "set null" }),
    slug: text("slug").notNull(),
    nameEn: text("name_en").notNull(),
    nameBn: text("name_bn").notNull(),
    descriptionEn: text("description_en"),
    descriptionBn: text("description_bn"),
    /** Extra search terms, incl. transliterations ("aloo", "potato", "আলু"). */
    searchTerms: text("search_terms")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    isActive: boolean("is_active").notNull().default(true),
    deletedAt: tz("deleted_at"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("products_slug_uq").on(t.slug),
    index("products_category_idx")
      .on(t.categoryId)
      .where(sql`${t.isActive}`),
    index("products_name_en_trgm").using("gin", t.nameEn.op("gin_trgm_ops")),
    index("products_name_bn_trgm").using("gin", t.nameBn.op("gin_trgm_ops")),
  ],
);

export const productImages = pgTable(
  "product_images",
  {
    id: id(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    altEn: text("alt_en").notNull(),
    /** Photo source and licence credit, e.g. "Unsplash / Jane Doe". */
    sourceCredit: text("source_credit"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [index("product_images_product_idx").on(t.productId, t.sortOrder)],
);

/**
 * Sellable unit with the customer selling price (set per product by admin).
 * For `sold_by = weight`, price_paisa is per `net_qty` `unit` and the final price
 * is adjusted after weighing.
 */
export const productVariants = pgTable(
  "product_variants",
  {
    id: id(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sku: text("sku").notNull(),
    label: text("label").notNull(),
    soldBy: soldBy("sold_by").notNull().default("unit"),
    netQty: integer("net_qty").notNull(),
    unit: measureUnit("unit").notNull(),
    barcode: text("barcode"),
    pricePaisa: paisa("price_paisa").notNull(),
    compareAtPaisa: paisa("compare_at_paisa"),
    maxPerOrder: integer("max_per_order").notNull().default(20),
    /** OTC pharmacy / wellness items that need extra rules (no prescription drugs at launch). */
    isRegulated: boolean("is_regulated").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    deletedAt: tz("deleted_at"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("product_variants_sku_uq").on(t.sku),
    uniqueIndex("product_variants_barcode_uq")
      .on(t.barcode)
      .where(sql`${t.barcode} is not null`),
    index("product_variants_product_idx").on(t.productId),
    check("product_variants_price_pos", sql`${t.pricePaisa} > 0`),
    check(
      "product_variants_compare_at",
      sql`${t.compareAtPaisa} is null or ${t.compareAtPaisa} > ${t.pricePaisa}`,
    ),
    check("product_variants_net_qty", sql`${t.netQty} > 0`),
    check("product_variants_max_per_order", sql`${t.maxPerOrder} between 1 and 999`),
  ],
);

/**
 * Which store stocks a variant, at what cost, and how many are free.
 * (The brief's "Inventory".) Invariant: 0 <= reserved_qty <= stock_qty.
 */
export const storeOffers = pgTable(
  "store_offers",
  {
    id: id(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    costPricePaisa: paisa("cost_price_paisa").notNull(),
    stockQty: integer("stock_qty").notNull().default(0),
    reservedQty: integer("reserved_qty").notNull().default(0),
    lowStockThreshold: integer("low_stock_threshold").notNull().default(5),
    isActive: boolean("is_active").notNull().default(true),
    lastConfirmedAt: tz("last_confirmed_at"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("store_offers_store_variant_uq").on(t.storeId, t.variantId),
    index("store_offers_variant_active_idx")
      .on(t.variantId)
      .where(sql`${t.isActive}`),
    check("store_offers_cost_nonneg", sql`${t.costPricePaisa} >= 0`),
    check("store_offers_stock_invariant", sql`${t.reservedQty} >= 0 and ${t.stockQty} >= ${t.reservedQty}`),
  ],
);
