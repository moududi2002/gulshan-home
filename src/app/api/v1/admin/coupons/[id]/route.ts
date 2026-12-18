import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { adminWriteActor } from "@/server/modules/catalog/admin-route";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { updateCouponInput } from "@/server/modules/coupons/coupons.schema";
import { updateCoupon } from "@/server/modules/coupons/coupons.service";

/** PATCH: pause, extend or limit a coupon. Its value and rules stay as published. */
export const PATCH = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await adminWriteActor(req, meta);
  const coupon = await updateCoupon(db, actor, id, await parseJson(req, updateCouponInput));
  return json({ coupon });
});
