import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { couponZones, coupons, productVariants, serviceZones } from "../db/schema";
import { productsByIds } from "../modules/catalog/catalog.query";

/**
 * What the Offers page shows. Only real, current offers: products whose price is below the
 * "was" price set by the admin, and coupons the admin chose to list publicly.
 */
export async function getOffers(db: Database, zoneCode: string | undefined, now = new Date()) {
  const discounted = await db
    .select({
      productId: productVariants.productId,
      best: sql<number>`max(1 - ${productVariants.pricePaisa}::float / ${productVariants.compareAtPaisa})`,
    })
    .from(productVariants)
    .where(
      and(
        eq(productVariants.isActive, true),
        isNull(productVariants.deletedAt),
        isNotNull(productVariants.compareAtPaisa),
        sql`${productVariants.compareAtPaisa} > ${productVariants.pricePaisa}`,
      ),
    )
    .groupBy(productVariants.productId)
    .orderBy(sql`2 desc`, asc(productVariants.productId))
    .limit(60);
  const products = await productsByIds(
    db,
    discounted.map((d) => d.productId),
    zoneCode,
  );

  const list = await db
    .select({
      id: coupons.id,
      code: coupons.code,
      description: coupons.description,
      type: coupons.type,
      amountPaisa: coupons.amountPaisa,
      percentBps: coupons.percentBps,
      maxDiscountPaisa: coupons.maxDiscountPaisa,
      minOrderPaisa: coupons.minOrderPaisa,
      firstOrderOnly: coupons.firstOrderOnly,
      endsAt: coupons.endsAt,
    })
    .from(coupons)
    .where(
      and(
        eq(coupons.isActive, true),
        eq(coupons.showOnOffers, true),
        lte(coupons.startsAt, now),
        gt(coupons.endsAt, now),
        // Not used up overall.
        sql`(${coupons.usageLimitTotal} is null or ${coupons.usageLimitTotal} >
          (select count(*) from coupon_redemptions r where r.coupon_id = ${coupons.id} and r.voided_at is null))`,
      ),
    )
    .orderBy(asc(coupons.endsAt))
    .limit(20);
  const zoneRows = list.length
    ? await db
        .select({ couponId: couponZones.couponId, name: serviceZones.nameEn })
        .from(couponZones)
        .innerJoin(serviceZones, eq(serviceZones.id, couponZones.zoneId))
        .where(
          inArray(
            couponZones.couponId,
            list.map((c) => c.id),
          ),
        )
    : [];
  const zonesOf = new Map<string, string[]>();
  for (const z of zoneRows) zonesOf.set(z.couponId, [...(zonesOf.get(z.couponId) ?? []), z.name]);
  return {
    products,
    coupons: list.map((c) => ({ ...c, zones: zonesOf.get(c.id) ?? [] })),
  };
}
