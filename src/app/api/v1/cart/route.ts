import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";
import { cartOwner, cartResponse, limitCartWrites } from "@/server/modules/cart/cart-route";
import { cartZoneInput } from "@/server/modules/cart/cart.schema";
import { clearCart, getCartView, setCartZone } from "@/server/modules/cart/cart.service";

/** GET: the current cart, revalidated (prices, availability, limits, fee estimate). */
export const GET = handle(async (req) => {
  const db = getDb();
  return json({ cart: await getCartView(db, await cartOwner(db, req)) });
});

/** PUT { zone }: choose the delivery area used for availability and fees. */
export const PUT = handle(async (req, meta) => {
  assertSameOrigin(req);
  const db = getDb();
  await limitCartWrites(db, meta);
  const { zone } = await parseJson(req, cartZoneInput);
  const owner = await cartOwner(db, req);
  const { newGuestToken } = await setCartZone(db, owner, zone);
  return cartResponse(db, owner, newGuestToken);
});

/** DELETE: remove every line (the chosen zone is kept). */
export const DELETE = handle(async (req, meta) => {
  assertSameOrigin(req);
  const db = getDb();
  await limitCartWrites(db, meta);
  const owner = await cartOwner(db, req);
  await clearCart(db, owner);
  return cartResponse(db, owner, null);
});
