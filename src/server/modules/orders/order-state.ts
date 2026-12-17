import type { orderStatus } from "../../db/schema";

/**
 * Order state machine (PRD "Order state machine"). Pure rules only: which moves exist and
 * who may make them. `transitionOrder()` applies them inside a transaction.
 */

export type OrderStatus = (typeof orderStatus.enumValues)[number];

/** Every move the business allows. Anything else is rejected with 409. */
export const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending_payment: ["placed", "payment_failed", "cancelled"],
  payment_failed: [],
  placed: ["confirmed", "cancelled"],
  confirmed: ["sourcing", "cancelled"],
  sourcing: ["awaiting_customer_approval", "availability_confirmed", "cancelled"],
  awaiting_customer_approval: ["sourcing", "cancelled"],
  availability_confirmed: ["packed", "cancelled"],
  packed: ["delivery_assigned"],
  delivery_assigned: ["picked_up"],
  picked_up: ["out_for_delivery"],
  out_for_delivery: ["delivered", "delivery_failed"],
  delivery_failed: ["out_for_delivery", "returned"],
  returned: ["refund_pending"],
  cancelled: ["refund_pending"],
  refund_pending: ["refunded"],
  delivered: [],
  refunded: [],
};

export type ActorKind = "customer" | "ops" | "rider" | "system";

const move = (from: OrderStatus, to: OrderStatus) => `${from}>${to}`;

/** Customers may cancel only before the stores start sourcing (PRD). */
const CUSTOMER_MOVES = new Set([
  move("pending_payment", "cancelled"),
  move("placed", "cancelled"),
  move("confirmed", "cancelled"),
]);

/** Day-to-day operations moves (permission `order:transition:ops`; cancelling also needs `order:cancel`). */
const OPS_MOVES = new Set([
  move("placed", "confirmed"),
  move("confirmed", "sourcing"),
  move("sourcing", "awaiting_customer_approval"),
  move("sourcing", "availability_confirmed"),
  move("awaiting_customer_approval", "sourcing"),
  move("availability_confirmed", "packed"),
  move("packed", "delivery_assigned"),
  move("delivery_failed", "out_for_delivery"),
  move("delivery_failed", "returned"),
  move("placed", "cancelled"),
  move("confirmed", "cancelled"),
  move("sourcing", "cancelled"),
  move("awaiting_customer_approval", "cancelled"),
  move("availability_confirmed", "cancelled"),
]);

/** Done by the rider app with proof (pickup at store, delivery OTP or photo). */
const RIDER_MOVES = new Set([
  move("delivery_assigned", "picked_up"),
  move("picked_up", "out_for_delivery"),
  move("out_for_delivery", "delivered"),
  move("out_for_delivery", "delivery_failed"),
  // Re-attempt after a failed delivery, once ops assigned it again.
  move("delivery_failed", "out_for_delivery"),
]);

/** Done by the server itself: verified payments, timeouts, refunds. */
const SYSTEM_MOVES = new Set([
  move("pending_payment", "placed"),
  move("pending_payment", "payment_failed"),
  move("pending_payment", "cancelled"),
  move("awaiting_customer_approval", "sourcing"),
  // Automatic progress from substitutions: a proposal needs the customer / all decided.
  move("sourcing", "awaiting_customer_approval"),
  // Automatic progress from store actions: first store accepts / every line resolved.
  move("confirmed", "sourcing"),
  move("sourcing", "availability_confirmed"),
  move("cancelled", "refund_pending"),
  move("returned", "refund_pending"),
  move("refund_pending", "refunded"),
]);

const BY_ACTOR: Record<ActorKind, Set<string>> = {
  customer: CUSTOMER_MOVES,
  ops: OPS_MOVES,
  rider: RIDER_MOVES,
  system: SYSTEM_MOVES,
};

export function isKnownTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/**
 * Whether this kind of actor may make the move in normal operation. An ops manager with
 * `order:override_status` may make any known move, with a written reason.
 */
export function actorMayMove(actor: ActorKind, from: OrderStatus, to: OrderStatus): boolean {
  return isKnownTransition(from, to) && BY_ACTOR[actor].has(move(from, to));
}

/** Statuses in which the order still holds reserved stock and a slot place. */
export const HOLDS_RESERVATION: ReadonlySet<OrderStatus> = new Set([
  "pending_payment",
  "placed",
  "confirmed",
  "sourcing",
  "awaiting_customer_approval",
  "availability_confirmed",
  "packed",
  "delivery_assigned",
  "picked_up",
  "out_for_delivery",
  "delivery_failed",
]);

/** Moving to these ends the order early: stock and the slot place are released. */
export const RELEASING: ReadonlySet<OrderStatus> = new Set(["cancelled", "payment_failed"]);
