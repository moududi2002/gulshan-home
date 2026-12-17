import { and, eq, inArray } from "drizzle-orm";
import type { Database } from "../db/client";
import { roles, staffZones, storeStaff, userRoles } from "../db/schema";
import { AppError } from "../http/errors";
import { readSessionToken } from "../http/cookies";
import { type Permission, type RoleKey, type Scope, SURFACE_ROLES, scopeFor } from "./permissions";
import type { Surface } from "./policy";
import { getSession, type SessionUser } from "./session.service";

/**
 * Two-factor (TOTP) is required on the admin surface, and on the ops surface for
 * ops managers (security skill: auth-otp-sessions.md).
 */
export function mfaRequired(surface: Surface, roleKeys: readonly RoleKey[]): boolean {
  return surface === "admin" || (surface === "ops" && roleKeys.includes("ops_manager"));
}

/** The authenticated actor of one request, limited to the roles valid on its surface. */
export type Principal = {
  userId: string;
  sessionId: string;
  surface: Surface;
  roles: RoleKey[];
  zoneIds: string[];
  storeIds: string[];
  mfaVerified: boolean;
};

/** Loads roles and scope data for a session. Roles not allowed on the surface are ignored. */
export async function loadPrincipal(db: Database, session: SessionUser): Promise<Principal> {
  const allowed = SURFACE_ROLES[session.surface] as readonly RoleKey[];
  const rows = await db
    .select({ key: roles.key })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(eq(userRoles.userId, session.userId), inArray(roles.key, [...allowed])));
  const roleKeys = rows.map((r) => r.key as RoleKey);

  const [zones, stores] = await Promise.all([
    db.select({ zoneId: staffZones.zoneId }).from(staffZones).where(eq(staffZones.userId, session.userId)),
    db.select({ storeId: storeStaff.storeId }).from(storeStaff).where(eq(storeStaff.userId, session.userId)),
  ]);

  return {
    userId: session.userId,
    sessionId: session.sessionId,
    surface: session.surface,
    roles: roleKeys,
    zoneIds: zones.map((z) => z.zoneId),
    storeIds: stores.map((s) => s.storeId),
    mfaVerified: session.mfaVerified,
  };
}

/** Resolves the request's session on a surface into a principal, or throws 401. */
export async function requirePrincipal(db: Database, req: Request, surface: Surface): Promise<Principal> {
  const session = await getSession(db, readSessionToken(req), surface);
  if (!session) throw new AppError("unauthenticated", "Please sign in.");
  const principal = await loadPrincipal(db, session);
  if (principal.roles.length === 0) throw new AppError("forbidden", "You do not have access to this area.");
  if (mfaRequired(surface, principal.roles) && !principal.mfaVerified) {
    throw new AppError("unauthenticated", "Two-factor verification is required.");
  }
  return principal;
}

/** Returns the widest scope the principal has for a permission, or throws 403 (deny by default). */
export function requirePermission(principal: Principal, permission: Permission): Scope {
  const scope = scopeFor(principal.roles, permission);
  if (!scope) throw new AppError("forbidden", "You do not have permission to do this.");
  return scope;
}

export function can(principal: Principal, permission: Permission): boolean {
  return scopeFor(principal.roles, permission) !== null;
}

/** What an object looks like for scope checks. Fill in what applies to the object type. */
export type ScopeTarget = {
  ownerUserId?: string | null;
  zoneId?: string | null;
  storeIds?: readonly string[];
  assignedRiderIds?: readonly string[];
};

/** True if the object falls inside the scope for this principal. */
export function inScope(principal: Principal, scope: Scope, target: ScopeTarget): boolean {
  switch (scope) {
    case "all":
      return true;
    case "zone":
      return !!target.zoneId && principal.zoneIds.includes(target.zoneId);
    case "store":
      return (target.storeIds ?? []).some((s) => principal.storeIds.includes(s));
    case "assigned":
      return (target.assignedRiderIds ?? []).includes(principal.userId);
    case "own":
      return !!target.ownerUserId && target.ownerUserId === principal.userId;
  }
}

/**
 * Permission + object check in one call. Out-of-scope objects answer 404, not 403,
 * so ids of other people's objects cannot be probed.
 */
export function authorize(principal: Principal, permission: Permission, target: ScopeTarget): void {
  const scope = requirePermission(principal, permission);
  if (!inScope(principal, scope, target)) throw new AppError("not_found", "Not found.");
}
