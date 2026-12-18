import { expect, type Page, test } from "@playwright/test";
import {
  DEMO_STAFF,
  DESKTOP,
  expectNoErrors,
  newPage,
  PHONE,
  placeCodOrder,
  staffPage,
  visible,
} from "./support/helpers";

/**
 * J-03, J-09, S-01, O-02, R-01: one Cash on Delivery order from checkout to the doorstep,
 * through every panel, the way the team will run it.
 */
test.describe.configure({ mode: "serial" });

let order: { orderId: string; orderNo: string; phone: string };
let customer: Page;

test("customer places a Cash on Delivery order (double-click places it once)", async ({ browser }) => {
  const s = await newPage(browser, PHONE);
  customer = s.page;
  order = await placeCodOrder(customer, undefined, {}, { doubleClick: true });
  expect(order.orderNo).toMatch(/^GH-\d{6}-\d{4}$/);
  await expect(visible(customer, "main").getByText("Cash on delivery").first()).toBeVisible();

  const list = await customer.request.get("/api/v1/me/orders");
  const body = JSON.stringify(await list.json());
  expect(body.split(order.orderNo).length - 1, "the order appears once").toBe(1);
  expectNoErrors(s.errors);
});

test("ops confirms the order", async ({ browser }) => {
  const { page, context, errors } = await staffPage(browser, "ops", DEMO_STAFF.ops, DESKTOP);
  await page.goto(`/ops/orders/${order.orderId}`);
  await expect(page.getByRole("heading", { name: order.orderNo })).toBeVisible();
  await page.getByRole("button", { name: "Confirm order" }).click();
  await expect(
    visible(page, "span")
      .filter({ hasText: /^Confirmed$/ })
      .first(),
  ).toBeVisible();
  expectNoErrors(errors);
  await context.close();
});

test("store accepts, picks every item and hands over", async ({ browser }) => {
  const { page, context, errors } = await staffPage(browser, "store", DEMO_STAFF.store, PHONE);
  const cards = () => visible(page, "li").filter({ has: page.getByRole("heading", { name: order.orderNo }) });
  await expect(cards().first()).toBeVisible();
  // Each click waits for its API answer: a button's label changes while it is busy, so
  // counting buttons alone could move on before the server has saved anything.
  const count = (name: string) => cards().getByRole("button", { name, exact: true }).count();
  const press = async (name: string, api: RegExp) => {
    const before = await count(name);
    const button = cards().getByRole("button", { name, exact: true }).first();
    const [res] = await Promise.all([page.waitForResponse((r) => api.test(r.url())), button.click()]);
    expect(res.status(), `${name} → ${res.url()} ${await res.text()}`).toBe(200);
    // The list refreshes after each answer; wait until this button is really gone.
    await expect.poll(() => count(name)).toBe(before - 1);
  };

  while ((await count("Accept order")) > 0) await press("Accept order", /\/sourcing-requests\/.+\/accept$/);
  await expect(cards().getByRole("button", { name: "Picked", exact: true }).first()).toBeVisible();
  while ((await count("Picked")) > 0) await press("Picked", /\/order-items\/.+\/pick$/);
  await expect(cards().getByRole("button", { name: "Ready for rider" }).first()).toBeVisible();
  while ((await count("Ready for rider")) > 0)
    await press("Ready for rider", /\/sourcing-requests\/.+\/ready$/);
  expectNoErrors(errors);
  await context.close();
});

test("ops packs the order and assigns a rider", async ({ browser }) => {
  const { page, context, errors } = await staffPage(browser, "ops", DEMO_STAFF.ops, DESKTOP);
  await page.goto(`/ops/orders/${order.orderId}`);
  // When the store marked every item the order is already "items collected"; otherwise ops confirm it.
  const collected = page.getByRole("button", { name: "All items collected" });
  await expect(collected.or(page.getByRole("button", { name: "Mark packed" })).first()).toBeVisible();
  if (await collected.isVisible()) await collected.click();
  const packed = page.getByRole("button", { name: "Mark packed" });
  await packed.click();
  await expect(packed).toBeHidden();
  await page.getByRole("button", { name: "Choose a rider" }).click();
  await page.getByRole("button", { name: "Assign rider" }).click();
  await expect(page.getByText(/Demo Rider/).first()).toBeVisible();
  expectNoErrors(errors);
  await context.close();
});

test("rider delivers: a wrong code is refused, the customer's code completes it", async ({ browser }) => {
  await customer.goto(`/account/orders/${order.orderId}`);
  const codeBox = visible(customer, "div").filter({ hasText: "Give this code to the rider" }).last();
  await expect(codeBox).toBeVisible();
  const code = (await codeBox.innerText()).match(/\b(\d{4})\b/)![1];

  const { page, context, errors } = await staffPage(browser, "rider", DEMO_STAFF.rider, PHONE);
  const card = () => visible(page, "article").filter({ hasText: order.orderNo }).first();
  for (const label of ["Accept delivery", "I have the bags", "Start delivery"]) {
    const btn = card().getByRole("button", { name: label });
    await btn.click();
    await expect(btn).toBeHidden();
  }
  const wrong = code === "0000" ? "1111" : "0000";
  await card().getByLabel("Customer's 4-digit code").fill(wrong);
  await card().getByRole("button", { name: "Delivered" }).click();
  await expect(card().getByText(/code/i).and(card().locator(".text-danger-600")).first()).toBeVisible();

  await card().getByLabel("Customer's 4-digit code").fill(code);
  await card().getByRole("button", { name: "Delivered" }).click();
  await expect(visible(page, "article").filter({ hasText: order.orderNo })).toHaveCount(0);
  expectNoErrors(errors.filter((e) => !/status of 4\d\d/.test(e)));
  await context.close();

  // J-09: the customer's timeline shows every step up to Delivered.
  await customer.reload();
  const history = visible(customer, "section").filter({
    has: customer.getByRole("heading", { name: "History" }),
  });
  for (const step of ["Order placed", "Confirmed", "Packed", "Rider assigned", "On the way", "Delivered"]) {
    await expect(history.getByText(step, { exact: true }).first()).toBeVisible();
  }
});

test("customer reviews a delivered product; it shows after an admin publishes it", async ({ browser }) => {
  await customer.goto("/p/demo-salt");
  const star = (n: string) => customer.locator("label").filter({ hasText: n });
  await star("2 stars").click();
  await star("4 stars").click();
  await expect(customer.getByRole("radio", { name: "4 stars" })).toBeChecked();
  await customer.getByLabel("Title (optional)").fill("Clean and dry");
  const sent = customer.waitForResponse((r) => r.url().includes("/api/v1/me/reviews/"));
  await customer.getByRole("button", { name: "Send review" }).click();
  expect((await sent).status()).toBe(200);
  await expect(customer.getByText("waiting to be checked")).toBeVisible();

  const { page, context, errors } = await staffPage(browser, "admin", DEMO_STAFF.admin);
  await page.goto("/admin/reviews");
  const item = visible(page, "li").filter({ hasText: "Clean and dry" });
  const done = page.waitForResponse((r) => r.url().includes("/api/v1/admin/reviews/"));
  await item.getByRole("button", { name: "Publish" }).click();
  expect((await done).status()).toBe(200);
  expectNoErrors(errors);
  await context.close();

  await customer.goto("/p/demo-salt");
  await expect(customer.getByText("4.0 · 1 review")).toBeVisible();
  await expect(customer.getByText("Clean and dry")).toBeVisible();
  await customer.context().close();
});
