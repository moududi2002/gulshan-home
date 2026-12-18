import { expect, test } from "@playwright/test";
import {
  DEMO_STAFF,
  E2E_ORIGIN,
  newCustomerPhone,
  newPage,
  PHONE,
  placeCodOrder,
  signInCustomer,
  staffPage,
  visible,
} from "./support/helpers";

/** X-01, IDOR, stored XSS, tampering, CSRF and headers (gulshanhome-security checklist). */
test.describe.configure({ mode: "serial" });

const XSS = `<img src=x onerror="window.__xss=1">`;
let order: { orderId: string; orderNo: string; phone: string };

test("every page sends the security headers", async ({ request }) => {
  const res = await request.get("/");
  const h = res.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["content-security-policy"]).toContain("object-src 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["permissions-policy"]).toContain("geolocation=(self)");
  expect(h["x-powered-by"]).toBeUndefined();
});

test("signed-out requests to private APIs get 401", async ({ request }) => {
  for (const path of [
    "/api/v1/me/orders",
    "/api/v1/ops/orders",
    "/api/v1/rider/assignments",
    "/api/v1/admin/coupons",
  ]) {
    expect((await request.get(path)).status(), path).toBe(401);
  }
});

test("customer text with HTML is shown as text, to the customer and to ops", async ({ browser }) => {
  const { page, context } = await newPage(browser);
  order = await placeCodOrder(page, newCustomerPhone(), { name: `Rahim ${XSS}`, house: `House ${XSS}` });
  await expect(visible(page, "main").getByText(XSS).first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();

  // Customer APIs reject unknown fields such as a client-sent price.
  const tamper = await page.request.put("/api/v1/cart/items", {
    headers: { origin: E2E_ORIGIN },
    data: { variantId: "0190a0f0-0000-7000-8000-000000000000", quantity: 1, pricePaisa: 1 },
  });
  expect(tamper.status()).toBe(400);

  // Cross-site writes are refused even with a valid session (CSRF).
  const csrf = await page.request.post("/api/v1/me/email", {
    headers: { origin: "https://evil.example" },
    data: { email: "x@example.com" },
  });
  expect(csrf.status()).toBe(403);

  // A customer session opens no staff API and no staff panel.
  for (const path of [
    "/api/v1/ops/orders",
    "/api/v1/admin/coupons",
    "/api/v1/rider/assignments",
    "/api/v1/store/sourcing-requests",
  ]) {
    expect((await page.request.get(path)).status(), path).not.toBe(200);
  }
  await page.goto("/ops");
  await expect(page.getByLabel("Mobile number")).toBeVisible();
  await context.close();

  const ops = await staffPage(browser, "ops", DEMO_STAFF.ops);
  await ops.page.goto(`/ops/orders/${order.orderId}`);
  await expect(visible(ops.page, "main").getByText(XSS).first()).toBeVisible();
  expect(await ops.page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  await ops.context.close();
});

test("another customer cannot see this order (IDOR)", async ({ browser }) => {
  const { page, context } = await newPage(browser);
  await signInCustomer(page, newCustomerPhone(), "/account");
  expect((await page.request.get(`/api/v1/me/orders/${order.orderId}`)).status()).toBe(404);
  expect((await page.request.get(`/api/v1/me/orders/${order.orderId}/tracking`)).status()).toBe(404);
  // The page streams, so the status is already 200 when "not found" is decided: check content.
  await page.goto(`/account/orders/${order.orderId}`);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeAttached();
  await expect(page.getByText(order.orderNo)).toHaveCount(0);
  await context.close();
});

test("a rider session opens no ops, admin or customer API", async ({ browser }) => {
  const { page, context } = await staffPage(browser, "rider", DEMO_STAFF.rider, PHONE);
  for (const path of [
    "/api/v1/ops/orders",
    "/api/v1/admin/coupons",
    "/api/v1/store/sourcing-requests",
    "/api/v1/me/orders",
  ]) {
    expect((await page.request.get(path)).status(), path).not.toBe(200);
  }
  await page.goto("/admin");
  await expect(page.getByLabel("Mobile number")).toBeVisible();
  await context.close();
});
