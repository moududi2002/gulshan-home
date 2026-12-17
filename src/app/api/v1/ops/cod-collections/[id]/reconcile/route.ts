import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { reconcileInput } from "@/server/modules/delivery/delivery.schema";
import { reconcileCod } from "@/server/modules/delivery/delivery.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST { discrepancyReason?, dispute? }: close (or dispute) one rider cash collection. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "ops");
  return json({ collection: await reconcileCod(db, actor, id, await parseJson(req, reconcileInput)) });
});
