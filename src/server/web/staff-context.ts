import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { loadPrincipal, mfaRequired, type Principal } from "../auth/authorize";
import { maskPhone } from "../auth/phone";
import { SESSION_COOKIE } from "../auth/policy";
import type { StaffSurface } from "../auth/staff-login.service";
import { getSession } from "../auth/session.service";
import { getDb } from "../db/client";
import { users } from "../db/schema";

export type StaffState =
  | { kind: "signed_out" }
  | { kind: "no_access" }
  | { kind: "mfa"; enrolled: boolean }
  | { kind: "ok"; principal: Principal; name: string | null; phoneMasked: string };

/**
 * Who is signed in on a staff surface, checked the same way as the API (roles valid on the
 * surface, two-factor where required). Server components use it; writes still go through the API.
 */
export const getStaffState = cache(async (surface: StaffSurface): Promise<StaffState> => {
  await connection();
  const db = getDb();
  const jar = await cookies();
  const session = await getSession(db, jar.get(SESSION_COOKIE)?.value, surface);
  if (!session) return { kind: "signed_out" };
  const principal = await loadPrincipal(db, session);
  if (principal.roles.length === 0) return { kind: "no_access" };
  if (mfaRequired(surface, principal.roles) && !principal.mfaVerified) {
    const [u] = await db.select({ t: users.totpEnabledAt }).from(users).where(eq(users.id, session.userId));
    return { kind: "mfa", enrolled: !!u?.t };
  }
  return { kind: "ok", principal, name: session.name, phoneMasked: maskPhone(session.phone) };
});

/**
 * For panel pages: the principal. The panel layout already sent signed-out visitors to
 * sign in, so a page only gets here signed out if the session ended mid-request.
 */
export async function requireStaff(
  surface: StaffSurface,
): Promise<{ principal: Principal; db: ReturnType<typeof getDb> }> {
  const state = await getStaffState(surface);
  if (state.kind !== "ok") redirect(`/${surface}/login`);
  return { principal: state.principal, db: getDb() };
}
