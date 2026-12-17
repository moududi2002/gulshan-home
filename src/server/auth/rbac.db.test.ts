import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rolePermissions, roles, serviceZones, stores, userRoles, users } from "../db/schema";
import { seedReferenceData } from "../db/seed/seed";
import { openTestDb } from "../db/test/helpers";
import { isAppError } from "../http/errors";
import { authorize, loadPrincipal, requirePermission, type Principal } from "./authorize";
import { PERMISSIONS, type RoleKey } from "./permissions";
import type { Surface } from "./policy";
import { createSession, getSession } from "./session.service";
import { disableUser, grantRole, revokeRole } from "./staff.service";

const { db, pool } = openTestDb();
let n = 0;
const phone = () => `+8801611${String(++n).padStart(6, "0")}`;
let g1: string;
let g2: string;
let storeA: string;
let storeB: string;

async function code(p: Promise<unknown> | (() => unknown)) {
  try {
    await (typeof p === "function" ? p() : p);
  } catch (e) {
    return isAppError(e) ? e.code : String(e);
  }
  return "no-error";
}

/** Creates a user with roles directly (test fixture), logs them in on a surface. */
async function staff(roleKeys: RoleKey[], surface: Surface, opts: { zones?: string[]; store?: string } = {}) {
  const [u] = await db.insert(users).values({ phone: phone() }).returning();
  for (const key of roleKeys) {
    const [r] = await db.select().from(roles).where(eq(roles.key, key));
    await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  }
  const { staffZones, storeStaff } = await import("../db/schema");
  if (opts.zones) await db.insert(staffZones).values(opts.zones.map((zoneId) => ({ userId: u.id, zoneId })));
  if (opts.store) await db.insert(storeStaff).values({ userId: u.id, storeId: opts.store });
  const s = await createSession(db, { userId: u.id, surface, ip: null, userAgent: null });
  const session = (await getSession(db, s.token, surface))!;
  return { user: u, token: s.token, principal: await loadPrincipal(db, session) };
}

beforeAll(async () => {
  await seedReferenceData(db);
  const zs = await db.select().from(serviceZones);
  g1 = zs.find((z) => z.code === "GULSHAN_1")!.id;
  g2 = zs.find((z) => z.code === "GULSHAN_2")!.id;
  const [a] = await db
    .insert(stores)
    .values({ zoneId: g1, slug: "rbac-a", name: "A", addressText: "x" })
    .returning();
  const [b] = await db
    .insert(stores)
    .values({ zoneId: g2, slug: "rbac-b", name: "B", addressText: "y" })
    .returning();
  storeA = a.id;
  storeB = b.id;
});
afterAll(async () => {
  await pool.end();
});

describe("seeded permission matrix", () => {
  it("mirrors the code matrix exactly and is idempotent", async () => {
    const expected = Object.values(PERMISSIONS).reduce((sum, p) => sum + Object.keys(p.grants).length, 0);
    expect(await db.$count(rolePermissions)).toBe(expected);
    await seedReferenceData(db);
    expect(await db.$count(rolePermissions)).toBe(expected);
  });
});

describe("principal and scopes", () => {
  it("only counts roles allowed on the session's surface", async () => {
    const { principal } = await staff(["customer", "admin"], "shop");
    expect(principal.roles).toEqual(["customer"]);
    expect(await code(() => requirePermission(principal, "catalog:write"))).toBe("forbidden");
  });

  it("limits ops agents to their zones and hides other objects as not found", async () => {
    const { principal } = await staff(["ops_agent"], "ops", { zones: [g1] });
    expect(await code(() => authorize(principal, "order:read", { zoneId: g1 }))).toBe("no-error");
    expect(await code(() => authorize(principal, "order:read", { zoneId: g2 }))).toBe("not_found");
    expect(await code(() => authorize(principal, "refund:approve", { zoneId: g1 }))).toBe("forbidden");
  });

  it("limits store staff to their store and riders to their deliveries", async () => {
    const st = await staff(["store_staff"], "store", { store: storeA });
    expect(await code(() => authorize(st.principal, "order_line:pick", { storeIds: [storeA] }))).toBe(
      "no-error",
    );
    expect(await code(() => authorize(st.principal, "order_line:pick", { storeIds: [storeB] }))).toBe(
      "not_found",
    );

    const rider = await staff(["rider"], "rider", { zones: [g1] });
    expect(
      await code(() => authorize(rider.principal, "delivery:update", { assignedRiderIds: [rider.user.id] })),
    ).toBe("no-error");
    expect(
      await code(() => authorize(rider.principal, "delivery:update", { assignedRiderIds: ["someone-else"] })),
    ).toBe("not_found");
  });

  it("lets customers see only their own orders", async () => {
    const c = await staff(["customer"], "shop");
    expect(await code(() => authorize(c.principal, "order:read", { ownerUserId: c.user.id }))).toBe(
      "no-error",
    );
    expect(await code(() => authorize(c.principal, "order:read", { ownerUserId: "other" }))).toBe(
      "not_found",
    );
  });
});

describe("role management", () => {
  let superAdmin: Principal;
  let admin: Principal;
  beforeAll(async () => {
    superAdmin = (await staff(["super_admin"], "admin")).principal;
    admin = (await staff(["admin"], "admin")).principal;
  });

  it("lets admin grant ops roles with zones, revoking the target's sessions", async () => {
    const target = await staff(["customer"], "shop");
    await grantRole(db, admin, target.user.id, "ops_agent", { zoneIds: [g2] });
    expect(await getSession(db, target.token, "shop")).toBeNull();
    const s = await createSession(db, { userId: target.user.id, surface: "ops", ip: null, userAgent: null });
    const p = await loadPrincipal(db, (await getSession(db, s.token, "ops"))!);
    expect(p.roles).toEqual(["ops_agent"]);
    expect(p.zoneIds).toEqual([g2]);
  });

  it("allows only super_admin to grant admin, and nobody to change their own roles", async () => {
    const target = await staff(["customer"], "shop");
    expect(await code(grantRole(db, admin, target.user.id, "admin"))).toBe("forbidden");
    expect(await code(grantRole(db, admin, target.user.id, "super_admin"))).toBe("forbidden");
    await grantRole(db, superAdmin, target.user.id, "admin");
    expect(await code(grantRole(db, superAdmin, superAdmin.userId, "ops_manager"))).toBe("forbidden");
  });

  it("requires role:assign and the right scope data", async () => {
    const opsManager = (await staff(["ops_manager"], "ops")).principal;
    const target = await staff(["customer"], "shop");
    expect(await code(grantRole(db, opsManager, target.user.id, "ops_agent", { zoneIds: [g1] }))).toBe(
      "forbidden",
    );
    expect(await code(grantRole(db, admin, target.user.id, "ops_agent"))).toBe("bad_request");
    expect(await code(grantRole(db, admin, target.user.id, "store_staff"))).toBe("bad_request");
  });

  it("revokes roles under the same rules", async () => {
    const target = await staff(["customer"], "shop");
    await grantRole(db, admin, target.user.id, "support");
    await revokeRole(db, admin, target.user.id, "support");
    expect(await code(revokeRole(db, admin, target.user.id, "support"))).toBe("not_found");
  });

  it("disables lower-ranked accounts and kills their sessions immediately", async () => {
    const victim = await staff(["ops_agent"], "ops", { zones: [g1] });
    await disableUser(db, admin, victim.user.id, "Left the company");
    expect(await getSession(db, victim.token, "ops")).toBeNull();
    const peer = await staff(["admin"], "admin");
    expect(await code(disableUser(db, admin, peer.user.id, "nope"))).toBe("forbidden");
    expect(await code(disableUser(db, admin, admin.userId, "self"))).toBe("forbidden");
    await disableUser(db, superAdmin, peer.user.id, "Super admin can");
  });
});
