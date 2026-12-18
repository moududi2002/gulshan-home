import { requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { handle, json, parseJson, parseQuery } from "@/server/http/handler";
import { adminWriteActor } from "@/server/modules/catalog/admin-route";
import { couponListQuery, createCouponInput } from "@/server/modules/coupons/coupons.schema";
import { createCoupon, listCoupons } from "@/server/modules/coupons/coupons.service";

/** GET ?active=&q=: coupons with how often each was used. */
export const GET = handle(async (req) => {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "admin");
  return json(await listCoupons(db, principal, parseQuery(req, couponListQuery)));
});

/** POST: create a coupon (flat, percent or free delivery), optionally limited to zones. */
export const POST = handle(async (req, meta) => {
  const { db, actor } = await adminWriteActor(req, meta);
  const coupon = await createCoupon(db, actor, await parseJson(req, createCouponInput));
  return json({ coupon }, { status: 201 });
});
