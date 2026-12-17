import { describe, expect, it } from "vitest";
import { orderStatus } from "../../db/schema";
import { actorMayMove, isKnownTransition, TRANSITIONS } from "./order-state";

describe("order state machine", () => {
  it("covers every status and only points at real statuses", () => {
    const all = new Set(orderStatus.enumValues);
    expect(Object.keys(TRANSITIONS).sort()).toEqual([...all].sort());
    for (const targets of Object.values(TRANSITIONS)) for (const t of targets) expect(all.has(t)).toBe(true);
  });

  it("keeps delivered, refunded and payment_failed terminal", () => {
    expect(TRANSITIONS.delivered).toEqual([]);
    expect(TRANSITIONS.refunded).toEqual([]);
    expect(TRANSITIONS.payment_failed).toEqual([]);
  });

  it("lets customers cancel only before sourcing", () => {
    expect(actorMayMove("customer", "placed", "cancelled")).toBe(true);
    expect(actorMayMove("customer", "confirmed", "cancelled")).toBe(true);
    expect(actorMayMove("customer", "sourcing", "cancelled")).toBe(false);
    expect(actorMayMove("customer", "placed", "confirmed")).toBe(false);
  });

  it("splits work between ops, riders and the system", () => {
    expect(actorMayMove("ops", "placed", "confirmed")).toBe(true);
    expect(actorMayMove("ops", "sourcing", "cancelled")).toBe(true);
    expect(actorMayMove("ops", "out_for_delivery", "delivered")).toBe(false); // needs the rider's proof
    expect(actorMayMove("rider", "out_for_delivery", "delivered")).toBe(true);
    expect(actorMayMove("ops", "pending_payment", "placed")).toBe(false); // only a verified payment
    expect(actorMayMove("system", "pending_payment", "placed")).toBe(true);
    expect(actorMayMove("ops", "packed", "cancelled")).toBe(false);
  });

  it("rejects moves that are not in the table for everyone", () => {
    expect(isKnownTransition("delivered", "cancelled")).toBe(false);
    for (const kind of ["customer", "ops", "rider", "system"] as const) {
      expect(actorMayMove(kind, "placed", "delivered")).toBe(false);
    }
  });
});
