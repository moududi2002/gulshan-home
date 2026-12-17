# RBAC Matrix

Code checks **permissions**, never role names. Roles map to permissions in a single config module (e.g. `auth/permissions.ts`). `:own` = only objects owned by the actor; `:store` = only objects of the actor's store(s); `:assigned` = only deliveries assigned to the rider; `:zone` = only within the actor's assigned zones.

## Roles
| Role | Surface | Description |
|---|---|---|
| `customer` | Website / app | Shops, manages own profile, addresses, orders |
| `rider` | Rider app | Delivers assigned orders, collects COD |
| `store_staff` | Store portal | Picks and packs orders for their store |
| `store_owner` | Store portal | Store staff + manages store stock, staff, hours |
| `support` | Admin (limited) | Views orders/customers, adds notes, cannot refund large amounts |
| `ops_agent` | Ops panel | Runs live orders: allocation, riders, substitutions |
| `ops_manager` | Ops panel | Ops agent + overrides, refunds, COD reconciliation, zones/slots |
| `admin` | Admin dashboard | Catalog, pricing, promotions, stores, staff, reports |
| `super_admin` | Admin dashboard | Admin + role management, system settings, audit log access |

## Permission matrix
| Permission | customer | rider | store_staff | store_owner | support | ops_agent | ops_manager | admin | super_admin |
|---|---|---|---|---|---|---|---|---|---|
| `catalog:read` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `catalog:write` | | | | | | | | ✓ | ✓ |
| `price:write` | | | | | | | | ✓ | ✓ |
| `promotion:write` | | | | | | | | ✓ | ✓ |
| `store_offer:write` (stock) | | | | :store | | | ✓ | ✓ | ✓ |
| `cart:write` | :own | | | | | | | | |
| `order:create` | :own | | | | | | | | |
| `order:read` | :own | :assigned | :store | :store | ✓ | :zone | ✓ | ✓ | ✓ |
| `order:cancel` | :own (before sourcing) | | | | | ✓ | ✓ | ✓ | ✓ |
| `order_line:pick` | | | :store | :store | | ✓ | ✓ | | |
| `order:transition:ops` | | | | | | :zone | ✓ | ✓ | ✓ |
| `order:override_status` | | | | | | | ✓ | | ✓ |
| `substitution:decide` | :own | | | | | ✓ | ✓ | | |
| `delivery:assign` | | | | | | :zone | ✓ | | |
| `delivery:update` | | :assigned | | | | | ✓ | | |
| `cod:reconcile` | | | | | | | ✓ | | ✓ |
| `refund:create` (≤ limit) | | | | | ✓ (small) | ✓ | ✓ | ✓ | ✓ |
| `refund:create` (> limit) | | | | | | | ✓ | ✓ | ✓ |
| `customer:read_pii` | :own | :assigned (masked) | | | ✓ | :zone | ✓ | ✓ | ✓ |
| `report:read` | | | | :store | | | ✓ | ✓ | ✓ |
| `data:export` | | | | | | | | ✓ | ✓ |
| `staff:manage` | | | | :store (staff only) | | | | ✓ | ✓ |
| `role:assign` | | | | | | | | | ✓ |
| `audit_log:read` | | | | | | | | ✓ | ✓ |
| `settings:write` | | | | | | | ✓ (zones/slots) | ✓ | ✓ |

## Rules
- Nobody can grant a role higher than their own; only `super_admin` assigns `admin`/`super_admin`.
- A user can hold multiple roles; permissions are the union, but each request runs in one surface (route prefix) and only that surface's roles apply.
- Disabling a staff account revokes all their sessions immediately.
- Every `:own`, `:store`, `:assigned`, `:zone` scope must be enforced in the database query, not only in UI.

## Test pattern
For each permission, test: allowed role succeeds; next-lower role gets 403; allowed role on another owner's object gets 403 or 404.
