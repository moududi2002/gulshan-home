# Gulshan Home Core Data Model

Relational (PostgreSQL recommended). Names are snake_case. All tables have `id` (UUID v7 or ULID), `created_at`, `updated_at` (UTC). Soft delete with `deleted_at` only for catalog and users; orders/payments are never deleted.

## Identity and places
| Table | Key columns | Notes |
|---|---|---|
| `users` | phone (E.164, unique), name, email?, status | Customers and staff share this table |
| `roles`, `user_roles` | role: customer, admin, ops_manager, ops_agent, store_owner, store_staff, rider, support | See security skill for RBAC |
| `delivery_zones` | code (`GULSHAN_1`, `GULSHAN_2`, `BANANI`), name_en, name_bn, polygon?, is_active, base_delivery_fee | Configurable, never hard-coded |
| `addresses` | user_id, zone_id, label, road, house, flat, floor, landmark, lat?, lng?, delivery_note, is_default | |

## Catalog
| Table | Key columns |
|---|---|
| `categories` | parent_id?, slug, name_en, name_bn, image, sort_order, is_active |
| `brands` | name, slug |
| `products` | category_id, brand_id?, slug, name_en, name_bn, description, tags[], is_active |
| `product_images` | product_id, url, alt, sort_order |
| `product_variants` | product_id, sku (unique), label ("500 g"), sold_by (`unit`\|`weight`), net_qty, unit (`g`,`kg`,`ml`,`l`,`pc`), barcode?, base_price_paisa, compare_at_price_paisa?, max_per_order, is_active |
| `stores` | name, zone_id, address, phone, opening_hours (JSON), prep_time_min, commission_pct?, status |
| `store_offers` | store_id, variant_id, cost_price_paisa, stock_qty, reserved_qty, is_active — unique (store_id, variant_id) |

Invariant: `available = stock_qty - reserved_qty >= 0` (DB `CHECK` constraint).

## Promotions
| Table | Key columns |
|---|---|
| `promotions` | type (`sale_price`,`percent_off`,`bundle`,`bogo`), scope (variant/category), value, starts_at, ends_at |
| `coupons` | code (unique, case-insensitive), type (`flat`,`percent`,`free_delivery`), value, max_discount_paisa?, min_order_paisa, usage_limit_total?, usage_limit_per_user, zone_ids?, first_order_only, starts_at, ends_at |
| `coupon_redemptions` | coupon_id, user_id, order_id — unique (coupon_id, order_id) |

## Cart
| Table | Key columns |
|---|---|
| `carts` | user_id? , guest_token_hash?, zone_id?, updated_at |
| `cart_items` | cart_id, variant_id, quantity, substitution_preference, substitute_variant_id? — unique (cart_id, variant_id) |

## Orders
| Table | Key columns |
|---|---|
| `orders` | order_no (human, e.g. `GH-241217-0042`), user_id, address_snapshot (JSON), zone_id, slot_start, slot_end, status, payment_method, payment_status, subtotal_paisa, discount_paisa, delivery_fee_paisa, small_order_fee_paisa, rounding_paisa, grand_total_paisa, coupon_id?, customer_note, idempotency_key (unique), placed_at |
| `order_lines` | order_id, variant_id, store_id, name_snapshot, variant_label_snapshot, unit_price_paisa, quantity, estimated_weight?, final_weight?, line_total_paisa, fulfilment_status, substitution_preference |
| `order_events` | order_id, from_status, to_status, actor_user_id, actor_role, reason, metadata (JSON), created_at — append-only |
| `substitutions` | order_line_id, original_variant_id, replacement_variant_id?, price_diff_paisa, status (`proposed`,`accepted`,`rejected`,`expired`), decided_by, decided_at |

## Delivery
| Table | Key columns |
|---|---|
| `riders` | user_id, vehicle_type, zone_ids[], status (`offline`,`available`,`on_task`) |
| `deliveries` | order_id (unique), rider_id?, status, assigned_at, picked_up_at, delivered_at, proof_type (`otp`,`photo`), proof_ref, delivery_otp_hash, failure_reason? |
| `cod_collections` | delivery_id, amount_paisa, collected_at, shift_id, reconciled_by?, reconciled_at? |

## Payments
| Table | Key columns |
|---|---|
| `payments` | order_id, provider (`bkash`,`nagad`,`sslcommerz`,`cod`), amount_paisa, currency, status (`initiated`,`pending`,`succeeded`,`failed`,`cancelled`,`refunded`,`partially_refunded`), provider_payment_id (unique per provider), idempotency_key, raw_response (JSON, secrets stripped) |
| `payment_events` | payment_id, type, payload_hash, received_at — webhook dedupe |
| `refunds` | payment_id, amount_paisa, reason, status, provider_refund_id, requested_by |

## Indexes to create early
- `orders (user_id, placed_at desc)`, `orders (status, slot_start)`, `order_lines (store_id, fulfilment_status)`, `store_offers (variant_id) where is_active`, `deliveries (rider_id, status)`, full-text/trigram index on product names (en + bn).

## Multi-vendor readiness
Marketplace mode later adds: store-owned listings (store sets price), per-store payouts (`store_settlements`), commission, store ratings. Because `store_id` already exists on offers and order lines, this is additive.
