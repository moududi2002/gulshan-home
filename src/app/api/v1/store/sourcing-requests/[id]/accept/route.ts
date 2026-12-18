import { handleWithParams, json, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { acceptRequest } from "@/server/modules/sourcing/sourcing.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST: accept the order part. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "store");
  await acceptRequest(db, actor, id);
  return json({ ok: true });
});
