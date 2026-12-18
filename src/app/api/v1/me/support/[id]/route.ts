import { handleWithParams, json, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { ticketOwner } from "@/server/modules/support/customer-route";
import { getMyTicket } from "@/server/modules/support/support.service";

/** GET: one own support request with the conversation (no internal staff notes). */
export const GET = handleWithParams<{ id: string }>(async (req, _meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, principal } = await ticketOwner(req);
  return json(await getMyTicket(db, principal.userId, id));
});
