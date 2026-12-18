/**
 * Role → permission matrix (security skill: references/rbac-matrix.md, plus the owner's
 * refund and financial-configuration decisions of 2026-12-18).
 *
 * This file is the single source of truth. `pnpm db:seed` mirrors it into the
 * permissions / role_permissions tables for reporting; code always checks permissions
 * through `can()` / `requirePermission()`, never role names.
 */

export const ROLES = [
  "customer",
  "rider",
  "store_staff",
  "store_owner",
  "support",
  "ops_agent",
  "ops_manager",
  "admin",
  "super_admin",
] as const;
export type RoleKey = (typeof ROLES)[number];

/**
 * Scopes, narrowest first:
 *  own      – objects the actor owns (their orders, cart, addresses)
 *  assigned – deliveries assigned to the rider
 *  store    – objects of the actor's store(s) (store_staff table)
 *  zone     – objects in the actor's zones (staff_zones table)
 *  all      – everything
 */
export type Scope = "own" | "assigned" | "store" | "zone" | "all";
const SCOPE_RANK: Record<Scope, number> = { own: 0, assigned: 1, store: 2, zone: 3, all: 4 };

type Grants = Partial<Record<RoleKey, Scope>>;

const ALL_STAFF_READ: Grants = {
  customer: "all",
  rider: "all",
  store_staff: "all",
  store_owner: "all",
  support: "all",
  ops_agent: "all",
  ops_manager: "all",
  admin: "all",
  super_admin: "all",
};

export const PERMISSIONS = {
  "catalog:read": { description: "View products and categories", grants: ALL_STAFF_READ },
  "catalog:write": {
    description: "Create and edit products, categories, images",
    grants: { admin: "all", super_admin: "all" },
  },
  "price:write": { description: "Change selling prices", grants: { admin: "all", super_admin: "all" } },
  "promotion:write": {
    description: "Manage promotions and coupons",
    grants: { admin: "all", super_admin: "all" },
  },
  "store:write": {
    description: "Create and edit stores",
    grants: { store_owner: "store", admin: "all", super_admin: "all" },
  },
  "store_offer:write": {
    description: "Update stock and cost price of store offers",
    grants: { store_owner: "store", ops_manager: "all", admin: "all", super_admin: "all" },
  },
  "cart:write": { description: "Manage own cart", grants: { customer: "own" } },
  "address:write": { description: "Manage own addresses", grants: { customer: "own" } },
  "wishlist:write": { description: "Manage own wishlist", grants: { customer: "own" } },
  "support:request": { description: "Open and reply to own support tickets", grants: { customer: "own" } },
  "review:write": { description: "Review products from own delivered orders", grants: { customer: "own" } },
  "profile:write": { description: "Change own name", grants: { customer: "own" } },
  "order:create": { description: "Place orders", grants: { customer: "own" } },
  "order:read": {
    description: "View orders",
    grants: {
      customer: "own",
      rider: "assigned",
      store_staff: "store",
      store_owner: "store",
      support: "all",
      ops_agent: "zone",
      ops_manager: "all",
      admin: "all",
      super_admin: "all",
    },
  },
  "order:cancel": {
    description: "Cancel orders (customers only before sourcing)",
    grants: { customer: "own", ops_agent: "zone", ops_manager: "all", admin: "all", super_admin: "all" },
  },
  "order_line:pick": {
    description: "Mark items picked / not found / price changed",
    grants: { store_staff: "store", store_owner: "store", ops_agent: "zone", ops_manager: "all" },
  },
  "order:transition:ops": {
    description: "Move orders through operational statuses",
    grants: { ops_agent: "zone", ops_manager: "all", admin: "all", super_admin: "all" },
  },
  "order:override_status": {
    description: "Force a status change with a reason",
    grants: { ops_manager: "all", super_admin: "all" },
  },
  "substitution:decide": {
    description: "Accept or reject substitutions",
    grants: { customer: "own", ops_agent: "zone", ops_manager: "all" },
  },
  "delivery:assign": { description: "Assign riders", grants: { ops_agent: "zone", ops_manager: "all" } },
  "delivery:update": {
    description: "Update delivery progress",
    grants: { rider: "assigned", ops_manager: "all" },
  },
  "cod:reconcile": {
    description: "Reconcile rider cash",
    grants: { ops_manager: "all", super_admin: "all" },
  },
  "refund:create": {
    description: "Request refunds (above the policy threshold they wait for approval)",
    grants: { support: "all", ops_agent: "zone", ops_manager: "all", admin: "all", super_admin: "all" },
  },
  "refund:approve": {
    description: "Approve refunds above the policy threshold (owner decision 2026-12-18)",
    grants: { ops_manager: "all", super_admin: "all" },
  },
  "rider_earning:approve": {
    description: "Approve and mark rider earnings paid",
    grants: { ops_manager: "all", super_admin: "all" },
  },
  "customer:read_pii": {
    description: "See customer phone and address",
    grants: {
      customer: "own",
      rider: "assigned",
      support: "all",
      ops_agent: "zone",
      ops_manager: "all",
      admin: "all",
      super_admin: "all",
    },
  },
  "review:moderate": {
    description: "Publish or hide product reviews",
    grants: { admin: "all", super_admin: "all" },
  },
  "support:manage": {
    description: "Handle support tickets",
    grants: { support: "all", ops_manager: "all", admin: "all", super_admin: "all" },
  },
  "report:read": {
    description: "View reports",
    grants: { store_owner: "store", ops_manager: "all", admin: "all", super_admin: "all" },
  },
  "data:export": { description: "Export data (audited)", grants: { admin: "all", super_admin: "all" } },
  "staff:manage": {
    description: "Create and disable staff accounts",
    grants: { store_owner: "store", admin: "all", super_admin: "all" },
  },
  "role:assign": { description: "Grant and revoke roles", grants: { admin: "all", super_admin: "all" } },
  "audit_log:read": { description: "Read the audit log", grants: { admin: "all", super_admin: "all" } },
  "settings:write": {
    description: "Operating hours, zones, slots and other non-financial settings",
    grants: { ops_manager: "all", admin: "all", super_admin: "all" },
  },
  "finance_config:write": {
    description:
      "Delivery fees, thresholds, COD limit, refund threshold, rider pay (owner decision: Super Admin)",
    grants: { super_admin: "all" },
  },
  "finance_config:read": {
    description: "View financial configuration and its history",
    grants: { ops_manager: "all", admin: "all", super_admin: "all" },
  },
} as const satisfies Record<string, { description: string; grants: Grants }>;

export type Permission = keyof typeof PERMISSIONS;

/** Rank used for "nobody grants a role above their own". Mirrors roles.rank in the seed. */
export const ROLE_RANK: Record<RoleKey, number> = {
  customer: 0,
  rider: 10,
  store_staff: 10,
  store_owner: 20,
  support: 30,
  ops_agent: 40,
  ops_manager: 50,
  admin: 80,
  super_admin: 100,
};

/** Which roles may act on each surface (route prefix). A request runs in exactly one surface. */
export const SURFACE_ROLES = {
  shop: ["customer"],
  rider: ["rider"],
  store: ["store_staff", "store_owner"],
  support: ["support"],
  ops: ["ops_agent", "ops_manager"],
  admin: ["admin", "super_admin"],
} as const satisfies Record<string, readonly RoleKey[]>;

/** Widest scope any of the roles has for a permission, or null if none grants it. */
export function scopeFor(roles: readonly RoleKey[], permission: Permission): Scope | null {
  const grants: Grants = PERMISSIONS[permission].grants;
  let best: Scope | null = null;
  for (const role of roles) {
    const s = grants[role];
    if (s && (best === null || SCOPE_RANK[s] > SCOPE_RANK[best])) best = s;
  }
  return best;
}

/** Roles an actor may grant or revoke: only below their own rank; super_admin may grant anything. */
export function canGrantRole(actorRoles: readonly RoleKey[], target: RoleKey): boolean {
  if (actorRoles.includes("super_admin")) return true;
  if (!actorRoles.some((r) => scopeFor([r], "role:assign"))) return false;
  const top = Math.max(...actorRoles.map((r) => ROLE_RANK[r]));
  return ROLE_RANK[target] < top;
}
