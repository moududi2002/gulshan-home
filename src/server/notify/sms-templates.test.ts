import { describe, expect, it } from "vitest";
import { renderSms } from "./sms";

describe("SMS texts", () => {
  it("are plain ASCII (one SMS part) and include the order number", () => {
    const keys = [
      "order_placed",
      "payment_received",
      "approval_needed",
      "out_for_delivery",
      "delivery_code",
      "delivery_failed",
      "order_cancelled",
      "refund_succeeded",
    ];
    for (const k of keys) {
      const text = renderSms(k, {
        orderNo: "GH-261218-0001",
        totalPaisa: 37_150,
        amountPaisa: 100_000,
        code: "4821",
      });
      expect(text, k).toMatch(/GH-261218-0001/);
      expect(/^[\x20-\x7E]*$/.test(text!), k).toBe(true);
      expect(text!.length, k).toBeLessThanOrEqual(160);
    }
    expect(renderSms("order_placed", { orderNo: "X", totalPaisa: 37_150 })).toContain("Tk 371.50");
    expect(renderSms("refund_succeeded", { orderNo: "X", amountPaisa: 100_000 })).toContain("Tk 1,000");
    expect(renderSms("delivery_code", { orderNo: "X", code: "4821" })).toContain("4821");
    expect(renderSms("nope", {})).toBeNull();
  });
});
