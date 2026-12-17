import { assertSameOrigin, handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { addressUpdateInput } from "@/server/modules/zones/address.schema";
import { deleteAddress, updateAddress } from "@/server/modules/zones/address.service";
import { addressOwner } from "@/server/modules/zones/customer-route";

/** PATCH: edit an own address (or make it the default). Someone else's address answers 404. */
export const PATCH = handleWithParams<{ id: string }>(async (req, _meta, params) => {
  const id = parseParam(params.id, idParam);
  assertSameOrigin(req);
  const { db, principal } = await addressOwner(req);
  const patch = await parseJson(req, addressUpdateInput);
  return json({ address: await updateAddress(db, principal.userId, id, patch) });
});

/** DELETE: remove an own address. Past orders keep their copy. */
export const DELETE = handleWithParams<{ id: string }>(async (req, _meta, params) => {
  const id = parseParam(params.id, idParam);
  assertSameOrigin(req);
  const { db, principal } = await addressOwner(req);
  await deleteAddress(db, principal.userId, id);
  return json({ ok: true });
});
