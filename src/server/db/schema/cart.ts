import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, timestamps, tz } from "./_shared";
import { productVariants, products } from "./catalog";
import { substitutionPreference } from "./enums";
import { users } from "./identity";
import { serviceZones } from "./zones";

/** A cart belongs to a user, or to a guest identified by a hashed cookie token. */
export const carts = pgTable(
  "carts",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    guestTokenHash: text("guest_token_hash"),
    zoneId: uuid("zone_id").references(() => serviceZones.id, { onDelete: "set null" }),
    expiresAt: tz("expires_at"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("carts_user_uq")
      .on(t.userId)
      .where(sql`${t.userId} is not null`),
    uniqueIndex("carts_guest_token_uq")
      .on(t.guestTokenHash)
      .where(sql`${t.guestTokenHash} is not null`),
    check("carts_owner", sql`${t.userId} is not null or ${t.guestTokenHash} is not null`),
  ],
);

/** The client only ever sends variant id + quantity; prices are computed on the server. */
export const cartItems = pgTable(
  "cart_items",
  {
    id: id(),
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    substitutionPreference: substitutionPreference("substitution_preference").notNull().default("best_match"),
    substituteVariantId: uuid("substitute_variant_id").references(() => productVariants.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("cart_items_cart_variant_uq").on(t.cartId, t.variantId),
    check("cart_items_quantity", sql`${t.quantity} between 1 and 999`),
  ],
);

export const wishlistItems = pgTable(
  "wishlist_items",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.productId] }),
    index("wishlist_items_user_created_idx").on(t.userId, t.createdAt.desc()),
  ],
);
