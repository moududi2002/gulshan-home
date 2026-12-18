import { assertSameOrigin, handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { ticketOwner } from "@/server/modules/support/customer-route";
import { customerReplyInput } from "@/server/modules/support/support.schema";
import { customerReply } from "@/server/modules/support/support.service";

/** POST { body }: answer on an own request. A resolved request opens again. */
export const POST = handleWithParams<{ id: string }>(async (req, _meta, params) => {
  const id = parseParam(params.id, idParam);
  assertSameOrigin(req);
  const { db, principal } = await ticketOwner(req);
  const { body } = await parseJson(req, customerReplyInput);
  return json(await customerReply(db, principal.userId, id, body), { status: 201 });
});
