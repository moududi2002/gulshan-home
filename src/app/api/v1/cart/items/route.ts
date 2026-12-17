import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, parseJson } from "@/server/http/handler";
import { cartOwner, cartResponse, limitCartWrites } from "@/server/modules/cart/cart-route";
import { cartItemInput } from "@/server/modules/cart/cart.schema";
import { setCartItem } from "@/server/modules/cart/cart.service";

/** PUT { variantId, quantity, substitutionPreference?, substituteVariantId? }: set one line (0 removes). */
export const PUT = handle(async (req, meta) => {
  assertSameOrigin(req);
  const db = getDb();
  await limitCartWrites(db, meta);
  const input = await parseJson(req, cartItemInput);
  const owner = await cartOwner(db, req);
  const { newGuestToken } = await setCartItem(db, owner, input);
  return cartResponse(db, owner, newGuestToken);
});
