import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { createRefundInput } from "@/server/modules/refunds/refunds.schema";
import { createOrderRefund } from "@/server/modules/refunds/refunds.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST: open a refund on an order's captured payment (approval needed above the policy threshold). */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "ops");
  const refund = await createOrderRefund(db, actor, id, await parseJson(req, createRefundInput));
  return json({ refund }, { status: 201 });
});
