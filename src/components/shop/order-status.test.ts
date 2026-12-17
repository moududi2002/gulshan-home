import { describe, expect, it } from "vitest";
import { orderStatus } from "@/server/db/schema";
import { customerCanCancel, STATUS_LABEL, trackStep } from "./order-status";

describe("order-status", () => {
  it("has a label for every database status", () => {
    for (const s of orderStatus.enumValues) expect(STATUS_LABEL[s]).toBeTruthy();
  });
  it("puts statuses on the tracking bar in order", () => {
    expect(trackStep("placed")).toBe(0);
    expect(trackStep("awaiting_customer_approval")).toBe(2);
    expect(trackStep("out_for_delivery")).toBe(4);
    expect(trackStep("delivered")).toBe(5);
    expect(trackStep("cancelled")).toBe(-1);
  });
  it("matches the server's customer cancel rule", () => {
    expect(customerCanCancel("confirmed")).toBe(true);
    expect(customerCanCancel("sourcing")).toBe(false);
  });
});
