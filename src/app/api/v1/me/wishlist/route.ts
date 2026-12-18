import { handle, json } from "@/server/http/handler";
import { wishlistOwner } from "@/server/modules/wishlist/customer-route";
import { wishlistProductIds } from "@/server/modules/wishlist/wishlist.service";

/** GET: ids of the products the signed-in customer saved, newest first. */
export const GET = handle(async (req) => {
  const { db, principal } = await wishlistOwner(req);
  return json({ productIds: await wishlistProductIds(db, principal.userId) });
});
