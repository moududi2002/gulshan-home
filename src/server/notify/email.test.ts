import { beforeAll, describe, expect, it } from "vitest";
import { resetServerEnvCache } from "../env";
import { renderEmail } from "./email";
import { makeEmailToken, normalizeEmail, readEmailToken } from "./email-verification";

beforeAll(() => {
  process.env.DATABASE_URL ??= "postgres://x@localhost/x";
  process.env.OTP_PEPPER ??= "unit-test-pepper-0123456789-0123456789";
  resetServerEnvCache();
});

describe("email templates", () => {
  const receipt = {
    orderNo: "GH-261218-0007",
    orderUrl: "https://gulshanhome.test/account/orders/abc",
    lines: [{ name: '<script>alert("x")</script> Rice', label: "5 kg", quantity: 1, lineTotalPaisa: 42_500 }],
    totals: {
      subtotalPaisa: 42_500,
      discountPaisa: 0,
      deliveryFeePaisa: 6_000,
      smallOrderFeePaisa: 3_000,
      roundingPaisa: 0,
      grandTotalPaisa: 51_500,
    },
  };

  it("escapes every value placed in HTML", () => {
    const m = renderEmail("order_receipt", receipt)!;
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.subject).toBe("Order placed · GH-261218-0007");
    expect(m.text).toContain("Total: Tk 515");
    expect(m.text).toContain("Small order fee: Tk 30");
  });

  it("renders the confirmation link and staff alerts; unknown templates render nothing", () => {
    const v = renderEmail("verify_email", {
      link: "https://gulshanhome.test/account/verify-email?token=a.b",
    })!;
    expect(v.html).toContain('href="https://gulshanhome.test/account/verify-email?token=a.b"');
    expect(renderEmail("staff_alert", { title: "T", detail: "<b>", link: "https://x.test" })!.html).toContain(
      "&lt;b&gt;",
    );
    expect(renderEmail("nope", {})).toBeNull();
  });
});

describe("email confirmation links", () => {
  it("round-trips, and refuses tampering and expiry", () => {
    const now = new Date("2026-12-18T00:00:00Z");
    const t = makeEmailToken("user-1", "nadia@example.com", now);
    expect(readEmailToken(t, now)).toEqual({ userId: "user-1", email: "nadia@example.com" });
    const [body, mac] = t.split(".");
    const forged = Buffer.from(
      JSON.stringify({ u: "user-2", e: "nadia@example.com", x: now.getTime() + 1e9 }),
    ).toString("base64url");
    expect(readEmailToken(`${forged}.${mac}`, now)).toBeNull();
    expect(readEmailToken(`${body}.${"0".repeat(64)}`, now)).toBeNull();
    expect(readEmailToken("garbage", now)).toBeNull();
    expect(readEmailToken(t, new Date(now.getTime() + 25 * 3_600_000))).toBeNull();
    expect(normalizeEmail("  Nadia@Example.COM ")).toBe("nadia@example.com");
  });
});
