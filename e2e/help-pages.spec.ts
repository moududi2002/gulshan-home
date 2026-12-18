import { expect, test } from "@playwright/test";
import {
  DEMO_STAFF,
  DESKTOP,
  expectNoErrors,
  newCustomerPhone,
  newPage,
  placeCodOrder,
  signInCustomer,
  staffPage,
  visible,
} from "./support/helpers";

test.describe.configure({ mode: "serial" });

test("support request: customer asks about an order, the support desk answers", async ({ browser }) => {
  const { page, context, errors } = await newPage(browser);
  const { orderNo } = await placeCodOrder(page);
  await page.getByRole("link", { name: "Get help with this order" }).click();
  await page.waitForURL((u) => u.pathname === "/contact");
  await expect(page.getByLabel("Order (optional)")).toHaveValue(/.+/);
  await expect(page.getByLabel("What is it about?")).toHaveValue("order_issue");

  // Empty form: errors are shown next to the fields, nothing is sent.
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByLabel("Subject")).toHaveAttribute("aria-invalid", "true");

  const subject = `Bread was stale ${Date.now() % 100000}`;
  await page.getByLabel("Subject").fill(subject);
  await page.getByRole("textbox", { name: "Message" }).fill("The bread in my order was past its date.");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.waitForURL((u) => /^\/account\/support\/[0-9a-f-]{36}$/.test(u.pathname));
  await expect(visible(page, "h1")).toHaveText(subject);
  await expect(page.getByRole("link", { name: `Order ${orderNo}` })).toBeVisible();
  await expect(page.getByText("Waiting for our team")).toBeVisible();
  const ticketUrl = page.url();

  const desk = await staffPage(browser, "support", DEMO_STAFF.support);
  await desk.page.goto("/support");
  await desk.page.getByRole("link", { name: new RegExp(subject) }).click();
  await desk.page.waitForURL((u) => u.pathname.startsWith("/support/tickets/"));
  await desk.page.getByLabel("Reply").fill("Sorry about that. We will refund the bread today.");
  const sent = desk.page.waitForResponse(
    (r) => r.url().endsWith("/messages") && r.request().method() === "POST",
  );
  await desk.page.getByRole("button", { name: "Send reply" }).click();
  expect((await sent).status()).toBe(201);
  await expect(desk.page.getByText("Waiting for customer").first()).toBeVisible();
  expectNoErrors(desk.errors);
  await desk.context.close();

  await page.goto(ticketUrl);
  await expect(page.getByText("We will refund the bread today.")).toBeVisible();
  await expect(page.getByText("Waiting for your reply")).toBeVisible();
  await expect(page.getByText("Gulshan Home support")).toBeVisible();
  await page.goto("/account/support");
  await expect(page.getByRole("link", { name: new RegExp(subject) })).toBeVisible();
  expectNoErrors(errors);
  await context.close();
});

test("wishlist: guests are asked to sign in; customers save and remove products", async ({ browser }) => {
  const { page, context, errors } = await newPage(browser, DESKTOP);
  await page.goto("/p/demo-miniket-rice");
  const name = (await visible(page, "h1").innerText()).trim();
  await page.getByRole("link", { name: "Sign in to save" }).click();
  await signInCustomer(page, newCustomerPhone(), "/p/demo-miniket-rice");
  const save = page.getByRole("button", { name: "Save to wishlist" });
  const saved = page.waitForResponse((r) => r.url().includes("/api/v1/me/wishlist/"));
  await save.click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByRole("button", { name: "Saved to wishlist" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.goto("/account/wishlist");
  await expect(page.getByRole("link", { name })).toBeVisible();
  await page.getByRole("button", { name: `Remove ${name} from wishlist` }).click();
  await expect(page.getByText("Nothing saved yet")).toBeVisible();

  // The heart on a product card saves too, and the account page changes the name.
  await page.goto("/c/rice-lentils-essentials");
  const heart = page.getByRole("button", { name: "Save Iodised salt to wishlist" });
  const savedCard = page.waitForResponse((r) => r.url().includes("/api/v1/me/wishlist/"));
  await heart.click();
  expect((await savedCard).status()).toBe(200);
  await expect(heart).toHaveAttribute("aria-pressed", "true");
  await page.goto("/account/wishlist");
  await expect(page.getByRole("link", { name: "Iodised salt" })).toBeVisible();
  await page.goto("/account");
  await page.getByLabel("Your name").fill("Nasrin Akter");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  expectNoErrors(errors);
  await context.close();
});

test("business details set by the admin appear on the contact page", async ({ browser }) => {
  const admin = await staffPage(browser, "admin", DEMO_STAFF.admin);
  await admin.page.goto("/admin/business");
  await admin.page.getByLabel("Support email").fill("help@gulshanhome.test");
  await admin.page.getByLabel("Support phone").fill("01711");
  await admin.page.getByRole("button", { name: "Save details" }).click();
  await expect(admin.page.getByText("Use the +8801XXXXXXXXX format.")).toBeVisible();
  await admin.page.getByLabel("Support phone").fill("+8801711000000");
  await admin.page.getByRole("button", { name: "Save details" }).click();
  await expect(admin.page.getByText("Saved.")).toBeVisible();
  expectNoErrors(admin.errors);
  await admin.context.close();

  const { page, context } = await newPage(browser);
  await page.goto("/contact");
  await expect(page.getByRole("link", { name: "help@gulshanhome.test" })).toBeVisible();
  await expect(page.getByRole("link", { name: "+8801711000000" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in to send a message" })).toBeVisible();
  await context.close();
});
