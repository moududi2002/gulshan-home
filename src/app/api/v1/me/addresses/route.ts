import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";
import { addressCreateInput } from "@/server/modules/zones/address.schema";
import { createAddress, listAddresses } from "@/server/modules/zones/address.service";
import { addressOwner } from "@/server/modules/zones/customer-route";

/** GET: the signed-in customer's saved addresses, default first. */
export const GET = handle(async (req) => {
  const { db, principal } = await addressOwner(req);
  return json({ addresses: await listAddresses(db, principal.userId) });
});

/** POST: save a new address. The first address becomes the default. */
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const { db, principal } = await addressOwner(req);
  const input = await parseJson(req, addressCreateInput);
  return json({ address: await createAddress(db, principal.userId, input) }, { status: 201 });
});
