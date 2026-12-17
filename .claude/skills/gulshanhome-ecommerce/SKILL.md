---
name: gulshanhome-ecommerce
description: Gulshan Home commerce business logic - catalog, categories, variants, pricing, inventory, cart, checkout, order creation, local store sourcing, substitutions, order status state machine, delivery workflow and Bangladesh payment integration (bKash, Nagad, SSLCommerz, COD). Use when designing schemas, APIs or services for products, carts, orders, stores, riders or payments.
---

# Gulshan Home E-commerce Logic

Gulshan Home is a **managed hyperlocal delivery** business: customers order from Gulshan Home; operations source items from partner local stores in Gulshan 1, Gulshan 2 and Banani; a Gulshan Home rider delivers. The model must later expand into a **multi-vendor marketplace** without a rewrite, so every product offer, stock record and order line is linked to a `store_id` from day one.

Detailed references:
- Data model and invariants: [references/data-model.md](references/data-model.md)
- Order and delivery state machines: [references/order-lifecycle.md](references/order-lifecycle.md)
- Payments in Bangladesh: [references/payments.md](references/payments.md)

Security rules for any of this code (auth, RBAC, payment verification, validation) live in the `gulshanhome-security` skill. Follow both.

## Non-negotiable business rules

1. **Money is integer paisa** (`BIGINT`, 1 BDT = 100 paisa). Never use floats. Currency is `BDT`; display with `৳`.
2. **Server is the source of truth for price.** The client sends `variant_id` and `quantity` only. Prices, discounts, fees and totals are recalculated on the server at checkout and stored as a snapshot on the order.
3. **Order lines are immutable snapshots** (name, variant label, unit price, store) so later catalog edits never change past orders.
4. **Status changes only through the state machine** service (`transitionOrder(orderId, toStatus, actor, reason)`), which validates the transition, writes an `order_events` row, and emits a domain event. No direct `UPDATE orders SET status`.
5. **Inventory is reserved, not decremented, at order placement**; it is committed when the store confirms pick, and released on cancel/timeout.
6. **Delivery zone is enforced server-side**: only Gulshan 1, Gulshan 2, Banani (configurable `delivery_zones` table with polygons or area codes). Out-of-zone checkout is rejected.
7. **Every mutation that can be retried is idempotent** (checkout, payment callback, status transitions) using an `idempotency_key`.
8. **Time zone**: store UTC in the database, display and schedule in `Asia/Dhaka`.

## Workflows

### 1. Catalog: products, categories, variants
- `Category` tree (max depth 3), with `slug`, `name_en`, `name_bn`, `sort_order`, `is_active`.
- `Product` = shared info (name_en, name_bn, description, brand, images, category, tags, `is_active`).
- `ProductVariant` = sellable unit (SKU, unit label e.g. "500 g", weight/volume, barcode, `base_price`, `compare_at_price`, `max_per_order`).
- `StoreOffer` = which store supplies a variant, at what `cost_price`, with stock. A variant is purchasable if at least one active store offer in the customer's zone has available stock.
- Weighted items (fish, meat, vegetables) use `sold_by = 'weight'` with an estimate; final price is adjusted after weighing within a configured tolerance (default ±10%) and the customer is told before delivery.
- Search must match English and Bangla names and common transliterations ("aloo", "আলু", "potato").

### 2. Pricing
Order of calculation (server only):
1. Line subtotal = `unit_price × qty` (unit price = variant price or active sale price).
2. Product-level promotions (sale price, bundle, BOGO).
3. Cart-level coupon (validate: active, date window, min order, usage limit per user and total, zone, first-order only).
4. Delivery fee by zone/slot; small-order fee if subtotal < threshold; free delivery threshold.
5. Rounding: round final total to the nearest whole taka for COD only; store the rounding line explicitly.
Store every component on the order (`subtotal`, `discount_total`, `delivery_fee`, `small_order_fee`, `rounding`, `grand_total`).

### 3. Cart
- Guest carts by signed cookie id; merge into user cart on login (sum quantities, cap at stock/limits).
- Cart stores `variant_id` + `quantity` + `substitution_preference` (`best_match` | `specific_item` | `no_substitute` | `call_me`) per line.
- On every cart read, revalidate: price changes, stock, inactive products, zone availability. Return warnings, not silent edits.
- Cart line limit and `max_per_order` enforced on add and on checkout.

### 4. Checkout and order creation
Single server transaction:
1. Lock and revalidate cart (stock, prices, zone, slot capacity, coupon).
2. Validate address belongs to the user and is in zone.
3. Reserve inventory per line on a chosen store offer (see sourcing).
4. Create `order` (`status = pending_payment` for online pay, `confirmed` for COD), `order_lines`, `order_events`, payment intent.
5. Clear the cart only after commit.
6. Return order id + next step (redirect to payment gateway or confirmation page).
Use the cart id + user id + a client-generated key as the idempotency key so double-clicks never create two orders.

### 5. Local store sourcing
- Allocation strategy (configurable): prefer one store for the whole order; else split by lowest cost among stores in the same zone with stock; respect store opening hours and prep time.
- Each order line has `store_id` and `fulfilment_status` (`allocated` → `picked` | `not_found` | `substituted`).
- Store portal shows a pick list per order; store staff mark each line. Ops can reassign a line to another store.
- Sourcing SLA timers: if a store does not accept within N minutes (default 5), auto-escalate to ops.

### 6. Substitutions
- Triggered when a line is `not_found` at pick time.
- Apply the customer's preference: `best_match` (same category, similar size, price ≤ +10%), `specific_item`, `no_substitute` (remove and refund), `call_me` (ops calls; timeout → remove).
- If the substitute costs more than the original, customer must approve in-app (push/SMS link) within a timeout (default 10 min); otherwise the line is removed.
- Recalculate totals; for prepaid orders, refund the difference or capture less; record a `substitution` row with original, replacement, price diff, approver.

### 7. Order status and delivery workflow
See the full state machine in [references/order-lifecycle.md](references/order-lifecycle.md). Main path:
`pending_payment → confirmed → sourcing → packing → ready_for_pickup → out_for_delivery → delivered`
Side exits: `cancelled`, `payment_failed`, `delivery_failed → returned`.
- Rider assignment: ops assigns (or auto-assign nearest available rider). Rider accepts, picks up (scan/confirm per store bag), delivers with proof: delivery OTP from customer or photo.
- COD: rider records collected amount; cash reconciliation per rider shift.
- Customer sees live status, ETA and rider contact (masked number).

### 8. Payments
Supported: **bKash**, **Nagad**, **card/mobile banking via SSLCommerz** (or similar aggregator), **Cash on Delivery**. Details, callback flow and reconciliation in [references/payments.md](references/payments.md). Golden rule: an order is `paid` only after server-to-server verification with the gateway, never because the browser was redirected to a success URL.

## Implementation checklist (per feature)
- [ ] Schema includes `store_id` where relevant (multi-vendor ready).
- [ ] Money as integer paisa; totals recalculated on server.
- [ ] State changes go through the state machine and write `order_events`.
- [ ] Idempotency on checkout, payment callbacks and transitions.
- [ ] Inventory reserve / commit / release paths all covered.
- [ ] Zone and slot validation on server.
- [ ] Notifications (SMS/push/email) emitted from domain events, not inline in controllers.
- [ ] Admin/ops can see and override with a recorded reason.
- [ ] Unit tests for pricing and state machine; integration test for checkout (see `gulshanhome-quality-check`).
