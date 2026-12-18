import { and, asc, desc, eq, ilike, inArray, isNull, sql } from "drizzle-orm";
import { writeAudit } from "../../audit/audit";
import { type Principal, requirePermission } from "../../auth/authorize";
import type { Database, DbOrTx } from "../../db/client";
import { pgErrorOf } from "../../db/errors";
import { couponRedemptions, coupons, couponZones, orders, serviceZones } from "../../db/schema";
import type { RequestMeta } from "../../http/context";
import { AppError } from "../../http/errors";
import { couponDiscount, normalizeCode } from "./coupon-rules";
import type { CreateCouponInput } from "./coupons.schema";

/**
 * Coupons (ADR 0013). Admins create them (`promotion:write`); customers apply one code per
 * order at checkout. Checks run inside the checkout transaction with the coupon row locked,
 * so two orders cannot both take the last use.
 */

type Coupon = typeof coupons.$inferSelect;
export type AppliedCoupon = { coupon: Coupon; discountPaisa: number; freeDelivery: boolean };

function invalid(reason: string, message: string, details: Record<string, unknown> = {}) {
  return new AppError("bad_request", message, undefined, { reason, ...details });
}

/** Validates a code for this customer, zone and items subtotal; throws 400 with a reason. */
export async function checkCoupon(
  tx: DbOrTx,
  input: { code: string; userId: string; zoneId: string; itemsSubtotalPaisa: number; lock?: boolean },
  now = new Date(),
): Promise<AppliedCoupon> {
  const q = tx
    .select()
    .from(coupons)
    .where(sql`upper(${coupons.code}) = ${normalizeCode(input.code)}`);
  const [coupon] = input.lock ? await q.for("update") : await q;
  if (!coupon || !coupon.isActive) throw invalid("coupon_invalid", "This code is not valid.");
  if (now < coupon.startsAt || now >= coupon.endsAt)
    throw invalid("coupon_expired", "This code is not active right now.");

  const zones = await tx.select().from(couponZones).where(eq(couponZones.couponId, coupon.id));
  if (zones.length > 0 && !zones.some((z) => z.zoneId === input.zoneId))
    throw invalid("coupon_zone", "This code does not work in your area.");
  if (input.itemsSubtotalPaisa < coupon.minOrderPaisa)
    throw invalid("coupon_min_order", "Add more items to use this code.", {
      minOrderPaisa: coupon.minOrderPaisa,
    });

  const live = and(eq(couponRedemptions.couponId, coupon.id), isNull(couponRedemptions.voidedAt));
  if (coupon.usageLimitTotal !== null && (await tx.$count(couponRedemptions, live)) >= coupon.usageLimitTotal)
    throw invalid("coupon_used_up", "This code has been fully used.");
  const mine = await tx.$count(couponRedemptions, and(live, eq(couponRedemptions.userId, input.userId)));
  if (mine >= coupon.usageLimitPerUser) throw invalid("coupon_used_up", "You have already used this code.");
  if (coupon.firstOrderOnly) {
    const before = await tx.$count(
      orders,
      and(eq(orders.userId, input.userId), sql`${orders.status} not in ('cancelled', 'payment_failed')`),
    );
    if (before > 0) throw invalid("coupon_first_order", "This code is only for your first order.");
  }
  return { coupon, ...couponDiscount(coupon, input.itemsSubtotalPaisa) };
}

/** Called by checkout after the order row exists. */
export async function recordRedemption(
  tx: DbOrTx,
  applied: AppliedCoupon,
  userId: string,
  orderId: string,
  discountPaisa: number,
) {
  await tx.insert(couponRedemptions).values({ couponId: applied.coupon.id, userId, orderId, discountPaisa });
}

/** A cancelled or unpaid order gives its use back. */
export async function voidRedemption(tx: DbOrTx, orderId: string, now = new Date()) {
  await tx
    .update(couponRedemptions)
    .set({ voidedAt: now })
    .where(and(eq(couponRedemptions.orderId, orderId), isNull(couponRedemptions.voidedAt)));
}

// ---------- admin ----------

type AdminActor = { principal: Principal; meta: RequestMeta };

function audit(tx: DbOrTx, actor: AdminActor, action: string, id: string, before: unknown, after: unknown) {
  return writeAudit(tx, {
    action,
    actorUserId: actor.principal.userId,
    actorRole: actor.principal.roles.join(","),
    targetType: "coupon",
    targetId: id,
    before: before as Record<string, unknown> | null,
    after: after as Record<string, unknown>,
    ip: actor.meta.ip,
    userAgent: actor.meta.userAgent,
    requestId: actor.meta.requestId,
  });
}

async function zoneIds(tx: DbOrTx, codes: string[] | undefined) {
  if (!codes || codes.length === 0) return [];
  const rows = await tx
    .select({ id: serviceZones.id, code: serviceZones.code })
    .from(serviceZones)
    .where(inArray(serviceZones.code, codes));
  const unknown = codes.filter((c) => !rows.some((r) => r.code === c));
  if (unknown.length) throw new AppError("bad_request", "Unknown zone.", undefined, { zones: unknown });
  return rows.map((r) => r.id);
}

export async function listCoupons(
  db: Database,
  principal: Principal,
  filter: { active?: "true" | "false"; q?: string },
) {
  requirePermission(principal, "promotion:write");
  const rows = await db
    .select({
      coupon: coupons,
      used: sql<number>`(select count(*) from ${couponRedemptions} r
        where r.coupon_id = ${coupons.id} and r.voided_at is null)::int`,
      zones: sql<string[]>`coalesce((select array_agg(z.code order by z.code) from ${couponZones} cz
        join ${serviceZones} z on z.id = cz.zone_id where cz.coupon_id = ${coupons.id}), '{}')`,
    })
    .from(coupons)
    .where(
      and(
        filter.active ? eq(coupons.isActive, filter.active === "true") : undefined,
        filter.q ? ilike(coupons.code, `%${filter.q.replace(/[%_\\]/g, "\\$&")}%`) : undefined,
      ),
    )
    .orderBy(desc(coupons.createdAt), asc(coupons.id))
    .limit(200);
  return { items: rows.map((r) => ({ ...r.coupon, used: r.used, zones: r.zones })) };
}

export async function createCoupon(db: Database, actor: AdminActor, input: CreateCouponInput) {
  requirePermission(actor.principal, "promotion:write");
  try {
    return await db.transaction(async (tx) => {
      const ids = await zoneIds(tx, input.zones);
      const [row] = await tx
        .insert(coupons)
        .values({
          code: normalizeCode(input.code),
          description: input.description ?? null,
          type: input.type,
          amountPaisa: input.type === "flat" ? input.amountPaisa : null,
          percentBps: input.type === "percent" ? input.percentBps : null,
          maxDiscountPaisa: input.type === "percent" ? (input.maxDiscountPaisa ?? null) : null,
          minOrderPaisa: input.minOrderPaisa ?? 0,
          usageLimitTotal: input.usageLimitTotal ?? null,
          usageLimitPerUser: input.usageLimitPerUser ?? 1,
          firstOrderOnly: input.firstOrderOnly ?? false,
          showOnOffers: input.showOnOffers ?? false,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          createdBy: actor.principal.userId,
        })
        .returning();
      if (ids.length)
        await tx.insert(couponZones).values(ids.map((zoneId) => ({ couponId: row.id, zoneId })));
      await audit(tx, actor, "coupon.created", row.id, null, { ...row, zones: input.zones ?? [] });
      return row;
    });
  } catch (err) {
    if (pgErrorOf(err)?.constraint === "coupons_code_upper_uq")
      throw new AppError("conflict", "A coupon with this code already exists.");
    throw err;
  }
}

export async function updateCoupon(
  db: Database,
  actor: AdminActor,
  id: string,
  input: {
    description?: string | null;
    endsAt?: Date;
    isActive?: boolean;
    showOnOffers?: boolean;
    usageLimitTotal?: number | null;
  },
) {
  requirePermission(actor.principal, "promotion:write");
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(coupons).where(eq(coupons.id, id)).for("update");
    if (!before) throw new AppError("not_found", "Coupon not found.");
    if (input.endsAt && input.endsAt <= before.startsAt)
      throw new AppError("bad_request", "The end must be after the start.");
    const [row] = await tx.update(coupons).set(input).where(eq(coupons.id, id)).returning();
    const changed = Object.fromEntries(
      Object.keys(input).map((k) => [k, (row as Record<string, unknown>)[k]]),
    );
    const was = Object.fromEntries(
      Object.keys(input).map((k) => [k, (before as Record<string, unknown>)[k]]),
    );
    await audit(tx, actor, "coupon.updated", id, was, changed);
    return row;
  });
}
