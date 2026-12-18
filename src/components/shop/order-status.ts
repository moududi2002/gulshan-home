/** Customer-facing wording for order states. Internal step names never reach the customer. */
export type OrderStatusName =
  | "pending_payment"
  | "payment_failed"
  | "placed"
  | "confirmed"
  | "sourcing"
  | "awaiting_customer_approval"
  | "availability_confirmed"
  | "packed"
  | "delivery_assigned"
  | "picked_up"
  | "out_for_delivery"
  | "delivered"
  | "delivery_failed"
  | "returned"
  | "cancelled"
  | "refund_pending"
  | "refunded";

export const STATUS_LABEL: Record<OrderStatusName, string> = {
  pending_payment: "Waiting for payment",
  payment_failed: "Payment failed",
  placed: "Order placed",
  confirmed: "Confirmed",
  sourcing: "Shopping your items",
  awaiting_customer_approval: "Needs your approval",
  availability_confirmed: "Items collected",
  packed: "Packed",
  delivery_assigned: "Rider assigned",
  picked_up: "Picked up by rider",
  out_for_delivery: "On the way",
  delivered: "Delivered",
  delivery_failed: "Delivery attempt failed",
  returned: "Returned",
  cancelled: "Cancelled",
  refund_pending: "Refund in progress",
  refunded: "Refunded",
};

export type Tone = "neutral" | "progress" | "attention" | "success" | "stopped";

export function statusTone(s: OrderStatusName): Tone {
  if (s === "delivered") return "success";
  if (s === "awaiting_customer_approval" || s === "delivery_failed" || s === "payment_failed")
    return "attention";
  if (s === "cancelled" || s === "returned" || s === "refunded" || s === "refund_pending") return "stopped";
  if (s === "pending_payment" || s === "placed") return "neutral";
  return "progress";
}

/** The five steps on the tracking bar, and which states belong to each. */
export const TRACK_STEPS: { label: string; states: OrderStatusName[] }[] = [
  { label: "Placed", states: ["placed", "pending_payment"] },
  { label: "Confirmed", states: ["confirmed"] },
  { label: "Shopping", states: ["sourcing", "awaiting_customer_approval", "availability_confirmed"] },
  { label: "Packed", states: ["packed", "delivery_assigned"] },
  { label: "On the way", states: ["picked_up", "out_for_delivery", "delivery_failed"] },
  { label: "Delivered", states: ["delivered"] },
];

/** Index of the current step, or -1 when the order left the normal path (cancelled, refunded…). */
export function trackStep(s: OrderStatusName): number {
  return TRACK_STEPS.findIndex((step) => step.states.includes(s));
}

/** The customer may cancel only before the stores start shopping (same rule as the server). */
export function customerCanCancel(s: OrderStatusName): boolean {
  return s === "placed" || s === "confirmed" || s === "pending_payment";
}
