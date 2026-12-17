import { staffSurface } from "@/server/auth/auth.schema";
import { loadPrincipal, mfaRequired } from "@/server/auth/authorize";
import { maskPhone } from "@/server/auth/phone";
import { getSession } from "@/server/auth/session.service";
import { getDb } from "@/server/db/client";
import { readSessionToken } from "@/server/http/cookies";
import { AppError } from "@/server/http/errors";
import { handle, json } from "@/server/http/handler";

/** GET /api/v1/staff/auth/session?surface=ops → who is signed in on that surface, and MFA state. */
export const GET = handle(async (req) => {
  const parsed = staffSurface.safeParse(new URL(req.url).searchParams.get("surface"));
  if (!parsed.success) throw new AppError("bad_request", "Unknown surface.");
  const db = getDb();
  const session = await getSession(db, readSessionToken(req), parsed.data);
  if (!session) return json({ user: null });
  const p = await loadPrincipal(db, session);
  return json({
    user: { id: p.userId, name: session.name, phoneMasked: maskPhone(session.phone) },
    roles: p.roles,
    mfaRequired: mfaRequired(p.surface, p.roles),
    mfaVerified: p.mfaVerified,
  });
});
