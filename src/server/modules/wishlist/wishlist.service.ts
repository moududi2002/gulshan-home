import { and, count, desc, eq, isNull } from "drizzle-orm";
import type { Database } from "../../db/client";
import { products, wishlistItems } from "../../db/schema";
import { AppError } from "../../http/errors";
import { productsByIds } from "../catalog/catalog.query";

/** A wishlist holds at most this many products. */
export const WISHLIST_MAX = 200;

export async function wishlistProductIds(db: Database, userId: string): Promise<string[]> {
  const rows = await db
    .select({ productId: wishlistItems.productId })
    .from(wishlistItems)
    .where(eq(wishlistItems.userId, userId))
    .orderBy(desc(wishlistItems.createdAt))
    .limit(WISHLIST_MAX);
  return rows.map((r) => r.productId);
}

export async function isInWishlist(db: Database, userId: string, productId: string) {
  const [row] = await db
    .select({ productId: wishlistItems.productId })
    .from(wishlistItems)
    .where(and(eq(wishlistItems.userId, userId), eq(wishlistItems.productId, productId)));
  return !!row;
}

/** Saves a product (idempotent). Only products that exist and are not removed can be saved. */
export async function addToWishlist(db: Database, userId: string, productId: string) {
  const [p] = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.id, productId), isNull(products.deletedAt), eq(products.isActive, true)));
  if (!p) throw new AppError("not_found", "Product not found.");
  const [{ n }] = await db.select({ n: count() }).from(wishlistItems).where(eq(wishlistItems.userId, userId));
  if (n >= WISHLIST_MAX && !(await isInWishlist(db, userId, productId)))
    throw new AppError("conflict", `Your wishlist is full (${WISHLIST_MAX} items). Remove something first.`);
  await db.insert(wishlistItems).values({ userId, productId }).onConflictDoNothing();
}

/** Removes a product (idempotent). */
export async function removeFromWishlist(db: Database, userId: string, productId: string) {
  await db
    .delete(wishlistItems)
    .where(and(eq(wishlistItems.userId, userId), eq(wishlistItems.productId, productId)));
}

/** Saved products that are still on sale, newest first, with availability in the chosen area. */
export async function wishlistProducts(db: Database, userId: string, zoneCode?: string) {
  return productsByIds(db, await wishlistProductIds(db, userId), zoneCode);
}
