import { pgEnum } from "drizzle-orm/pg-core";

/*
 * Status values are PostgreSQL enums so invalid values are rejected by the database.
 * Adding a value later is a cheap `ALTER TYPE ... ADD VALUE` migration.
 * Allowed *transitions* between statuses live in the domain services, not here.
 */

// Identity
export const userStatus = pgEnum("user_status", ["active", "disabled", "deleted"]);
export const permissionScope = pgEnum("permission_scope", ["all", "own", "store", "assigned", "zone"]);
export const otpPurpose = pgEnum("otp_purpose", ["login", "checkout", "phone_change", "staff_login"]);
export const sessionSurface = pgEnum("session_surface", [
  "shop",
  "admin",
  "ops",
  "store",
  "rider",
  "support",
]);

// Places and stores
export const storeType = pgEnum("store_type", ["partner", "hub"]);
export const storeStatus = pgEnum("store_status", ["pending", "active", "paused", "closed"]);
export const storeStaffRole = pgEnum("store_staff_role", ["owner", "staff"]);

// Catalog
export const soldBy = pgEnum("sold_by", ["unit", "weight"]);
export const measureUnit = pgEnum("measure_unit", ["g", "kg", "ml", "l", "pc", "pack"]);
export const substitutionPreference = pgEnum("substitution_preference", [
  "best_match",
  "specific_item",
  "no_substitute",
  "call_me",
]);

// Promotions
export const promotionType = pgEnum("promotion_type", ["sale_price", "percent_off"]);
export const couponType = pgEnum("coupon_type", ["flat", "percent", "free_delivery"]);

// Orders (state machine in docs/PRD.md section 4)
export const orderStatus = pgEnum("order_status", [
  "pending_payment",
  "payment_failed",
  "placed",
  "confirmed",
  "sourcing",
  "awaiting_customer_approval",
  "availability_confirmed",
  "packed",
  "delivery_assigned",
  "picked_up",
  "out_for_delivery",
  "delivered",
  "delivery_failed",
  "returned",
  "cancelled",
  "refund_pending",
  "refunded",
]);
export const deliveryType = pgEnum("delivery_type", ["asap", "scheduled"]);
export const fulfilmentStatus = pgEnum("fulfilment_status", [
  "pending",
  "allocated",
  "available",
  "price_changed",
  "not_found",
  "substituted",
  "picked",
  "removed",
]);
export const sourcingStatus = pgEnum("sourcing_status", [
  "pending",
  "accepted",
  "rejected",
  "preparing",
  "ready",
  "picked_up",
  "cancelled",
]);
export const substitutionStatus = pgEnum("substitution_status", [
  "proposed",
  "accepted",
  "rejected",
  "expired",
  "cancelled",
]);

// Payments
export const paymentMethod = pgEnum("payment_method", ["cod", "bkash", "nagad", "sslcommerz", "paystation"]);
export const paymentStatus = pgEnum("payment_status", [
  "initiated",
  "pending",
  "succeeded",
  "failed",
  "cancelled",
  "refunded",
  "partially_refunded",
]);
export const refundStatus = pgEnum("refund_status", [
  "requested",
  "approved",
  "processing",
  "succeeded",
  "failed",
  "rejected",
]);

// Delivery
export const riderStatus = pgEnum("rider_status", ["offline", "available", "on_task", "suspended"]);
export const vehicleType = pgEnum("vehicle_type", ["bicycle", "motorbike", "on_foot", "van"]);
export const assignmentStatus = pgEnum("assignment_status", [
  "assigned",
  "accepted",
  "picked_up",
  "out_for_delivery",
  "delivered",
  "failed",
  "cancelled",
]);
export const deliveryFailureReason = pgEnum("delivery_failure_reason", [
  "customer_unreachable",
  "wrong_address",
  "refused",
  "other",
]);
export const deliveryProofType = pgEnum("delivery_proof_type", ["otp", "photo"]);
export const codStatus = pgEnum("cod_status", ["collected", "reconciled", "disputed"]);
export const riderEarningStatus = pgEnum("rider_earning_status", ["pending", "approved", "paid", "voided"]);

// Engagement and support
export const reviewStatus = pgEnum("review_status", ["pending", "published", "hidden"]);
export const notificationChannel = pgEnum("notification_channel", ["sms", "email", "in_app"]);
export const notificationStatus = pgEnum("notification_status", ["queued", "sent", "failed", "read"]);
export const ticketStatus = pgEnum("ticket_status", [
  "open",
  "in_progress",
  "pending_customer",
  "escalated",
  "resolved",
  "closed",
]);
export const ticketPriority = pgEnum("ticket_priority", ["low", "normal", "high", "urgent"]);

// Infrastructure
export const outboxStatus = pgEnum("outbox_status", ["pending", "processing", "done", "failed"]);
