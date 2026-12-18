import { and, avg, count, desc, eq, inArray, sql } from "drizzle-orm";
import { type Principal, requirePermission } from "../../auth/authorize";
import type { Database } from "../../db/client";
import { orderItems, orders, products, reviews, users } from "../../db/schema";
import { AppError } from "../../http/errors";
import { type Actor, audit } from "../sourcing/sourcing.service";
import type { ReviewInput } from "./reviews.schema";

/**
 * Reviews come only from customers who received the product (a delivered order where the
 * line was actually picked). Every new or edited review waits for a moderator before it is
 * shown, so nothing unchecked appears on the shop.
 */

/** The latest delivered order in which this customer received the product, or null. */
export async function deliveredOrderFor(db: Database, userId: string, productId: string) {
  const [row] = await db
    .select({ orderId: orders.id })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        eq(orders.userId, userId),
        eq(orders.status, "delivered"),
        eq(orderItems.productId, productId),
        inArray(orderItems.fulfilmentStatus, ["picked", "available"]),
      ),
    )
    .orderBy(desc(orders.placedAt))
    .limit(1);
  return row?.orderId ?? null;
}

export async function myReview(db: Database, userId: string, productId: string) {
  const [r] = await db
    .select({
      id: reviews.id,
      rating: reviews.rating,
      title: reviews.title,
      body: reviews.body,
      status: reviews.status,
    })
    .from(reviews)
    .where(and(eq(reviews.userId, userId), eq(reviews.productId, productId)));
  return r ?? null;
}

/** Writes (or rewrites) the customer's one review of a product. It goes back to moderation. */
export async function saveReview(db: Database, userId: string, productId: string, input: ReviewInput) {
  const [p] = await db.select({ id: products.id }).from(products).where(eq(products.id, productId));
  if (!p) throw new AppError("not_found", "Product not found.");
  const orderId = await deliveredOrderFor(db, userId, productId);
  if (!orderId)
    throw new AppError("forbidden", "You can review a product after it has been delivered to you.");
  const values = {
    rating: input.rating,
    title: input.title || null,
    body: input.body || null,
    status: "pending" as const,
    orderId,
    updatedAt: new Date(),
  };
  const [r] = await db
    .insert(reviews)
    .values({ productId, userId, ...values })
    .onConflictDoUpdate({ target: [reviews.userId, reviews.productId], set: values })
    .returning({ id: reviews.id, status: reviews.status });
  return r;
}

export async function deleteMyReview(db: Database, userId: string, productId: string) {
  await db.delete(reviews).where(and(eq(reviews.userId, userId), eq(reviews.productId, productId)));
}

/** Published reviews for the product page: average, count and the latest 20. First names only. */
export async function productReviews(db: Database, productId: string) {
  const published = and(eq(reviews.productId, productId), eq(reviews.status, "published"));
  const [[stats], items] = await Promise.all([
    db
      .select({ count: count(), average: avg(reviews.rating) })
      .from(reviews)
      .where(published),
    db
      .select({
        id: reviews.id,
        rating: reviews.rating,
        title: reviews.title,
        body: reviews.body,
        name: users.name,
        createdAt: reviews.createdAt,
      })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.userId))
      .where(published)
      .orderBy(desc(reviews.createdAt))
      .limit(20),
  ]);
  return {
    count: stats.count,
    average: stats.average ? Math.round(Number(stats.average) * 10) / 10 : null,
    items: items.map(({ name, ...r }) => ({ ...r, author: firstName(name) })),
  };
}

/** "Rahim U." from "Rahim Uddin"; "Customer" when no name is set. Never the phone number. */
export function firstName(name: string | null): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "Customer";
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
}

// ---------- moderation ----------

export async function listReviewsForModeration(
  db: Database,
  principal: Principal,
  status: "pending" | "published" | "hidden",
) {
  requirePermission(principal, "review:moderate");
  const items = await db
    .select({
      id: reviews.id,
      rating: reviews.rating,
      title: reviews.title,
      body: reviews.body,
      status: reviews.status,
      productName: products.nameEn,
      productSlug: products.slug,
      author: users.name,
      updatedAt: reviews.updatedAt,
    })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    .innerJoin(users, eq(users.id, reviews.userId))
    .where(eq(reviews.status, status))
    .orderBy(status === "pending" ? sql`${reviews.updatedAt} asc` : desc(reviews.updatedAt))
    .limit(200);
  return { items: items.map((i) => ({ ...i, author: firstName(i.author) })) };
}

export async function moderateReview(db: Database, actor: Actor, id: string, status: "published" | "hidden") {
  requirePermission(actor.principal, "review:moderate");
  return db.transaction(async (tx) => {
    const [r] = await tx
      .update(reviews)
      .set({ status, updatedAt: new Date() })
      .where(eq(reviews.id, id))
      .returning({ id: reviews.id, status: reviews.status });
    if (!r) throw new AppError("not_found", "Review not found.");
    await audit(tx, actor, `review.${status}`, "review", id, { status });
    return r;
  });
}
