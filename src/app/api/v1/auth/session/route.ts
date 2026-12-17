import { maskPhone } from "@/server/auth/phone";
import { getSession } from "@/server/auth/session.service";
import { getDb } from "@/server/db/client";
import { readSessionToken } from "@/server/http/cookies";
import { handle, json } from "@/server/http/handler";

/** GET /api/v1/auth/session → the signed-in customer, or { user: null }. */
export const GET = handle(async (req) => {
  const session = await getSession(getDb(), readSessionToken(req), "shop");
  if (!session) return json({ user: null });
  return json({
    user: { id: session.userId, name: session.name, phoneMasked: maskPhone(session.phone) },
  });
});
