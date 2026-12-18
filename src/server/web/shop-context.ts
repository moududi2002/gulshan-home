import { cookies } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import { SESSION_COOKIE } from "../auth/policy";
import { getSession } from "../auth/session.service";
import { getDb } from "../db/client";
import { CART_COOKIE } from "../http/cookies";
import { type CartOwner, getCartView } from "../modules/cart/cart.service";

/**
 * Per-request shop state for server components: who is signed in, their cart and chosen
 * delivery area. Reads cookies, so every page using it renders per request.
 */
export const getShopContext = cache(async () => {
  // Request-time data from here on (cart, stock, "now" for expiry checks).
  await connection();
  const db = getDb();
  const jar = await cookies();
  const session = await getSession(db, jar.get(SESSION_COOKIE)?.value, "shop");
  const guestToken = jar.get(CART_COOKIE)?.value;
  const owner: CartOwner | null = session ? { userId: session.userId } : guestToken ? { guestToken } : null;
  const cart = await getCartView(db, owner);
  return {
    db,
    userId: session?.userId ?? null,
    phone: session?.phone ?? null,
    cart,
    zoneCode: cart.zone?.code ?? null,
  };
});
