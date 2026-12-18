import { assertSameOrigin, handleWithParams, json, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { wishlistOwner } from "@/server/modules/wishlist/customer-route";
import { addToWishlist, removeFromWishlist } from "@/server/modules/wishlist/wishlist.service";

/** PUT: save a product to the wishlist (saving twice is fine). */
export const PUT = handleWithParams<{ productId: string }>(async (req, _meta, params) => {
  const productId = parseParam(params.productId, idParam);
  assertSameOrigin(req);
  const { db, principal } = await wishlistOwner(req);
  await addToWishlist(db, principal.userId, productId);
  return json({ saved: true });
});

/** DELETE: remove a product from the wishlist. */
export const DELETE = handleWithParams<{ productId: string }>(async (req, _meta, params) => {
  const productId = parseParam(params.productId, idParam);
  assertSameOrigin(req);
  const { db, principal } = await wishlistOwner(req);
  await removeFromWishlist(db, principal.userId, productId);
  return json({ saved: false });
});
