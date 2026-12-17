import { describe, expect, it } from "vitest";
import { ROLE_SEED } from "../db/seed/reference-data";
import { canGrantRole, PERMISSIONS, ROLE_RANK, ROLES, scopeFor, SURFACE_ROLES } from "./permissions";

describe("permission matrix", () => {
  it("keeps role ranks in sync with the seeded roles", () => {
    expect(Object.fromEntries(ROLE_SEED.map((r) => [r.key, r.rank]))).toEqual(ROLE_RANK);
    expect([...ROLES].sort()).toEqual(ROLE_SEED.map((r) => r.key).sort());
  });

  it("only uses known roles in grants", () => {
    for (const [perm, def] of Object.entries(PERMISSIONS)) {
      for (const role of Object.keys(def.grants)) expect(ROLES, `${perm} → ${role}`).toContain(role);
    }
  });

  it("follows the owner's money rules", () => {
    expect(scopeFor(["super_admin"], "finance_config:write")).toBe("all");
    for (const r of ROLES.filter((x) => x !== "super_admin")) {
      expect(scopeFor([r], "finance_config:write"), r).toBeNull();
    }
    expect(scopeFor(["ops_manager"], "refund:approve")).toBe("all");
    expect(scopeFor(["super_admin"], "refund:approve")).toBe("all");
    expect(scopeFor(["ops_agent"], "refund:approve")).toBeNull();
    expect(scopeFor(["support"], "refund:approve")).toBeNull();
    expect(scopeFor(["admin"], "refund:approve")).toBeNull();
  });

  it("never gives customers, riders or stores staff powers", () => {
    const staffOnly = [
      "catalog:write",
      "price:write",
      "role:assign",
      "audit_log:read",
      "data:export",
      "order:override_status",
    ] as const;
    for (const p of staffOnly) {
      expect(scopeFor(["customer", "rider", "store_staff"], p), p).toBeNull();
    }
    expect(scopeFor(["customer"], "order:read")).toBe("own");
    expect(scopeFor(["rider"], "order:read")).toBe("assigned");
    expect(scopeFor(["store_staff"], "order:read")).toBe("store");
    expect(scopeFor(["ops_agent"], "order:read")).toBe("zone");
  });

  it("takes the widest scope across roles", () => {
    expect(scopeFor(["ops_agent", "ops_manager"], "order:read")).toBe("all");
  });

  it("does not let anyone grant a role at or above their own (except super_admin)", () => {
    expect(canGrantRole(["admin"], "ops_manager")).toBe(true);
    expect(canGrantRole(["admin"], "admin")).toBe(false);
    expect(canGrantRole(["admin"], "super_admin")).toBe(false);
    expect(canGrantRole(["super_admin"], "super_admin")).toBe(true);
    expect(canGrantRole(["ops_manager"], "ops_agent")).toBe(false); // no role:assign
  });

  it("keeps admin surfaces closed to customers", () => {
    expect(SURFACE_ROLES.admin).not.toContain("customer");
    expect(SURFACE_ROLES.shop).toEqual(["customer"]);
  });
});
