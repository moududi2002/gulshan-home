import { and, eq, inArray } from "drizzle-orm";
import type { Database } from "../db/client";
import { roles, staffZones, storeStaff, userRoles, users } from "../db/schema";
import { writeAudit } from "../audit/audit";
import { AppError } from "../http/errors";
import type { Principal } from "./authorize";
import { requirePermission } from "./authorize";
import { canGrantRole, ROLE_RANK, type RoleKey } from "./permissions";
import { revokeAllSessions } from "./session.service";

async function rolesOf(db: Database, userId: string): Promise<RoleKey[]> {
  const rows = await db
    .select({ key: roles.key })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(eq(userRoles.userId, userId));
  return rows.map((r) => r.key as RoleKey);
}

const topRank = (rs: readonly RoleKey[]) => Math.max(-1, ...rs.map((r) => ROLE_RANK[r]));

/**
 * Grants a role. Rules: needs role:assign; nobody grants a role at or above their own rank
 * (only super_admin grants admin/super_admin); the target's sessions are revoked so the
 * new privileges start with a fresh login. Audited.
 */
export async function grantRole(
  db: Database,
  actor: Principal,
  targetUserId: string,
  role: RoleKey,
  opts: { zoneIds?: string[]; storeId?: string } = {},
) {
  requirePermission(actor, "role:assign");
  if (!canGrantRole(actor.roles, role)) throw new AppError("forbidden", "You cannot grant this role.");
  if (targetUserId === actor.userId) throw new AppError("forbidden", "You cannot change your own roles.");
  if ((role === "store_staff" || role === "store_owner") && !opts.storeId) {
    throw new AppError("bad_request", "A store is required for store roles.");
  }
  if ((role === "ops_agent" || role === "rider") && !opts.zoneIds?.length) {
    throw new AppError("bad_request", "At least one zone is required for this role.");
  }

  return db.transaction(async (tx) => {
    const [target] = await tx.select().from(users).where(eq(users.id, targetUserId)).for("update");
    if (!target) throw new AppError("not_found", "User not found.");
    const [r] = await tx.select().from(roles).where(eq(roles.key, role));
    if (!r) throw new Error(`Role ${role} missing: run pnpm db:seed`);

    await tx
      .insert(userRoles)
      .values({ userId: target.id, roleId: r.id, grantedBy: actor.userId })
      .onConflictDoNothing();
    if (opts.zoneIds?.length) {
      await tx
        .insert(staffZones)
        .values(opts.zoneIds.map((zoneId) => ({ userId: target.id, zoneId })))
        .onConflictDoNothing();
    }
    if (opts.storeId) {
      await tx
        .insert(storeStaff)
        .values({
          storeId: opts.storeId,
          userId: target.id,
          role: role === "store_owner" ? "owner" : "staff",
        })
        .onConflictDoUpdate({
          target: [storeStaff.storeId, storeStaff.userId],
          set: { role: role === "store_owner" ? "owner" : "staff" },
        });
    }
    const revoked = await revokeAllSessions(tx, target.id);
    await writeAudit(tx, {
      action: "role.granted",
      actorUserId: actor.userId,
      actorRole: actor.roles.join(","),
      targetType: "user",
      targetId: target.id,
      after: { role, zoneIds: opts.zoneIds ?? [], storeId: opts.storeId ?? null, sessionsRevoked: revoked },
    });
  });
}

/** Revokes a role under the same rank rules. Sessions of the target are revoked. */
export async function revokeRole(db: Database, actor: Principal, targetUserId: string, role: RoleKey) {
  requirePermission(actor, "role:assign");
  if (!canGrantRole(actor.roles, role)) throw new AppError("forbidden", "You cannot revoke this role.");
  if (targetUserId === actor.userId) throw new AppError("forbidden", "You cannot change your own roles.");
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(roles).where(eq(roles.key, role));
    const deleted = await tx
      .delete(userRoles)
      .where(and(eq(userRoles.userId, targetUserId), eq(userRoles.roleId, r.id)))
      .returning();
    if (deleted.length === 0) throw new AppError("not_found", "The user does not have this role.");
    if (role === "store_staff" || role === "store_owner") {
      await tx.delete(storeStaff).where(eq(storeStaff.userId, targetUserId));
    }
    const revoked = await revokeAllSessions(tx, targetUserId);
    await writeAudit(tx, {
      action: "role.revoked",
      actorUserId: actor.userId,
      actorRole: actor.roles.join(","),
      targetType: "user",
      targetId: targetUserId,
      before: { role },
      after: { sessionsRevoked: revoked },
    });
  });
}

/**
 * Disables an account and immediately revokes all its sessions. Staff may only disable
 * accounts ranked below them; nobody disables themselves.
 */
export async function disableUser(db: Database, actor: Principal, targetUserId: string, reason: string) {
  requirePermission(actor, "staff:manage");
  if (targetUserId === actor.userId) throw new AppError("forbidden", "You cannot disable your own account.");
  if (reason.trim().length < 3) throw new AppError("bad_request", "A reason is required.");
  const targetRoles = await rolesOf(db, targetUserId);
  if (!actor.roles.includes("super_admin") && topRank(targetRoles) >= topRank(actor.roles)) {
    throw new AppError("forbidden", "You cannot disable this account.");
  }
  return db.transaction(async (tx) => {
    const [u] = await tx
      .update(users)
      .set({ status: "disabled" })
      .where(and(eq(users.id, targetUserId), inArray(users.status, ["active"])))
      .returning({ id: users.id });
    if (!u) throw new AppError("not_found", "Active user not found.");
    const revoked = await revokeAllSessions(tx, targetUserId);
    await writeAudit(tx, {
      action: "user.disabled",
      actorUserId: actor.userId,
      actorRole: actor.roles.join(","),
      targetType: "user",
      targetId: targetUserId,
      after: { reason: reason.trim(), sessionsRevoked: revoked },
    });
  });
}
