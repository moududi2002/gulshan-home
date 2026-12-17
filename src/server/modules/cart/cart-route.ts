import { getSession } from "../../auth/session.service";
import type { Database } from "../../db/client";
import { cartCookie, readCartToken, readSessionToken } from "../../http/cookies";
import type { RequestMeta } from "../../http/context";
import { json } from "../../http/handler";
import { consumeRateLimit } from "../../http/rate-limit";
import { getSetting } from "../settings/settings.service";
import { type CartOwner, getCartView } from "./cart.service";

/** A signed-in customer owns their cart; otherwise the guest cart cookie does, if any. */
export async function cartOwner(db: Database, req: Request): Promise<CartOwner | null> {
  const session = await getSession(db, readSessionToken(req), "shop");
  if (session) return { userId: session.userId };
  const guestToken = readCartToken(req);
  return guestToken ? { guestToken } : null;
}

/** Cart writes are cheap but unauthenticated, so they are limited per IP. */
export function limitCartWrites(db: Database, meta: RequestMeta) {
  return consumeRateLimit(db, {
    key: `cart:write:ip:${meta.ip ?? "unknown"}`,
    limit: 120,
    windowSeconds: 60,
  });
}

/** Responds with the fresh cart, setting the guest cookie when a guest cart was just created. */
export async function cartResponse(db: Database, owner: CartOwner | null, newGuestToken: string | null) {
  const headers = new Headers();
  let effective = owner;
  if (newGuestToken) {
    const { guestCartDays } = await getSetting(db, "cart");
    headers.append("set-cookie", cartCookie(newGuestToken, guestCartDays * 86_400));
    effective = { guestToken: newGuestToken };
  }
  return json({ cart: await getCartView(db, effective) }, { headers });
}
