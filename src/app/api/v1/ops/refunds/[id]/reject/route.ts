import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { rejectRefundInput } from "@/server/modules/refunds/refunds.schema";
import { rejectOrderRefund } from "@/server/modules/refunds/refunds.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST: reject a requested refund, with a reason. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "ops");
  const { reason } = await parseJson(req, rejectRefundInput);
  const refund = await rejectOrderRefund(db, actor, id, reason);
  return json({ refund });
});
