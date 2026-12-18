import { handleWithParams, json, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { approveOrderRefund } from "@/server/modules/refunds/refunds.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST: approve a refund above the threshold (a different person from the requester). */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "ops");
  const refund = await approveOrderRefund(db, actor, id);
  return json({ refund });
});
