import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { completeRefundInput } from "@/server/modules/refunds/refunds.schema";
import { completeOrderRefund } from "@/server/modules/refunds/refunds.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST: record a COD refund as paid back, with the cash receipt or transfer reference. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "ops");
  const refund = await completeOrderRefund(db, actor, id, await parseJson(req, completeRefundInput));
  return json({ refund });
});
