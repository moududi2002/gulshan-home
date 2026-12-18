import { createHmac } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { type Browser, type BrowserContext, expect, type Page } from "@playwright/test";

const SERVER_LOG = "e2e/.output/server.log";
export const PHONE = { width: 390, height: 844 } as const;
export const DESKTOP = { width: 1280, height: 900 } as const;
export const E2E_ORIGIN = `http://localhost:${process.env.E2E_PORT ?? 3200}`;

export const DEMO_STAFF = {
  ops: "01700000001",
  store: "01700000002",
  rider: "01700000003",
  admin: "01700000004",
  opsManager: "01700000005",
  support: "01700000006",
} as const;

/** A fresh customer number per call, so per-phone sign-in limits never collide. */
export function newCustomerPhone(): string {
  return "0181" + String(Date.now() % 10_000_000).padStart(7, "0");
}

/** Byte offset of the server log now: codes are read only from lines written after it. */
export function logMark(): number {
  try {
    return statSync(SERVER_LOG).size;
  } catch {
    return 0;
  }
}

/** Reads the sign-in code printed by the development SMS sender for this phone. */
export async function readCode(phone: string, since: number): Promise<string> {
  const tail = phone.slice(-8);
  for (let i = 0; i < 60; i++) {
    const text = readFileSync(SERVER_LOG).subarray(since).toString("utf8");
    const lines = text.split("\n").filter((l) => l.includes("[dev-sms]") && l.includes(tail));
    const m = lines.at(-1)?.match(/\b(\d{6})\b/);
    if (m) return m[1];
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No sign-in code for …${tail} in the server log`);
}

/** RFC 6238 code from a base32 secret (staff authenticator). */
export function totp(secret: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac("sha1", key).update(msg).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}

/** Signs a customer in through /login and lands on `next`. */
export async function signInCustomer(page: Page, phone: string, next = "/account") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Mobile number").fill(phone);
  const since = logMark();
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("6-digit code").fill(await readCode("+880" + phone.slice(1), since));
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => u.pathname === next.split("?")[0]);
}

const authenticatorSecrets = new Map<string, string>();

/** Signs a staff member in to one panel (`/ops`, `/store`, `/rider`, `/admin`). */
export async function signInStaff(
  page: Page,
  surface: "ops" | "store" | "rider" | "admin" | "support",
  phone: string,
) {
  await page.goto(`/${surface}/login`);
  await page.getByLabel("Mobile number").fill(phone);
  const since = logMark();
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("6-digit SMS code").fill(await readCode("+880" + phone.slice(1), since));
  await page.getByRole("button", { name: "Continue" }).click();
  const mfa = page.getByLabel("6-digit authenticator code");
  const done = page.waitForURL((u) => u.pathname === `/${surface}`);
  const which = await Promise.race([
    done.then(() => "in" as const),
    mfa.waitFor().then(() => "mfa" as const),
  ]);
  if (which === "mfa") {
    const shown = await page
      .locator("p.font-mono")
      .textContent({ timeout: 2_000 })
      .catch(() => null);
    const secret = shown?.trim() || authenticatorSecrets.get(phone);
    if (!secret) throw new Error("No authenticator secret for " + phone);
    authenticatorSecrets.set(phone, secret);
    await mfa.fill(totp(secret));
    await page.getByRole("button", { name: "Verify and sign in" }).click();
    await page.waitForURL((u) => u.pathname === `/${surface}`);
  }
}

/** A new context whose console errors and page errors fail the test at the end. */
export async function newPage(browser: Browser, viewport: { width: number; height: number } = PHONE) {
  const context: BrowserContext = await browser.newContext({ viewport, timezoneId: "Asia/Dhaka" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  return { page, context, errors };
}

export function expectNoErrors(errors: string[]) {
  // Expected failures we provoke ourselves show up as 4xx responses in the console.
  const real = errors.filter(
    (e) => !/Failed to load resource: the server responded with a status of 4\d\d/.test(e),
  );
  expect(real, "browser console errors").toEqual([]);
}

/** Only the visible copy of an element (Next keeps earlier routes hidden in the DOM). */
export const visible = (page: Page, selector: string) => page.locator(`${selector}:visible`);

/** Chooses the delivery area the way a first-time visitor does. */
export async function chooseArea(page: Page, area = "Banani") {
  await page.goto("/delivery-area");
  await page
    .getByRole("button", { name: new RegExp(area) })
    .first()
    .click();
  await expect(page.getByText(`Delivering to ${area}`).first()).toBeVisible();
}

/** Adds products by their visible names from one category page. */
export async function addToCart(page: Page, categorySlug: string, names: string[]) {
  await page.goto(`/c/${categorySlug}`);
  for (const name of names) {
    const saved = page.waitForResponse(
      (r) => r.url().includes("/api/v1/cart") && r.request().method() !== "GET",
    );
    await page
      .getByRole("button", { name: new RegExp(`^Add ${name}`) })
      .first()
      .click();
    expect((await saved).ok()).toBe(true);
  }
}

/** Fills and saves a new address on the checkout page. */
export async function addCheckoutAddress(
  page: Page,
  a: { name: string; phone: string; house: string; road: string },
) {
  const add = page.getByRole("button", { name: "Add a new address" });
  if (await add.isVisible()) await add.click();
  await page.getByLabel("Recipient name").fill(a.name);
  await page.locator("form").getByLabel("Mobile number").fill(a.phone);
  await page.getByRole("textbox", { name: "House" }).fill(a.house);
  await page.getByRole("textbox", { name: "Road" }).fill(a.road);
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByRole("button", { name: "Add a new address" })).toBeVisible();
}

/**
 * A new customer places a Cash on Delivery order for salt and oil in Banani.
 * Returns the order id and number, with the page left on the order page.
 */
export async function placeCodOrder(
  page: Page,
  phone = newCustomerPhone(),
  address: { name?: string; house?: string; road?: string } = {},
  opts: { doubleClick?: boolean } = {},
) {
  await chooseArea(page);
  await addToCart(page, "rice-lentils-essentials", ["Iodised salt", "Soybean oil"]);
  await signInCustomer(page, phone, "/checkout");
  await addCheckoutAddress(page, {
    name: address.name ?? "E2E Customer",
    phone,
    house: address.house ?? "House 5",
    road: address.road ?? "Road 11",
  });
  const place = page.getByRole("button", { name: /Place order/ });
  if (opts.doubleClick) await place.dblclick();
  else await place.click();
  await page.waitForURL((u) => u.pathname.startsWith("/account/orders/"));
  const orderId = new URL(page.url()).pathname.split("/").pop()!;
  const orderNo = (await visible(page, "h1").innerText()).replace("Order ", "").trim();
  return { orderId, orderNo, phone };
}

/**
 * A page signed in to a staff panel. The session is saved for the rest of the run, so each
 * demo staff member asks for one sign-in code only (codes are rate limited per phone).
 */
export async function staffPage(
  browser: Browser,
  surface: "ops" | "store" | "rider" | "admin" | "support",
  phone: string,
  viewport: { width: number; height: number } = DESKTOP,
) {
  const stateFile = `e2e/.output/state-${surface}-${phone}.json`;
  const context = await browser.newContext({
    viewport,
    timezoneId: "Asia/Dhaka",
    storageState: existsSync(stateFile) ? stateFile : undefined,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(`/${surface}`);
  const signedIn = await page
    .getByRole("button", { name: "Sign out" })
    .waitFor({ timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  if (!signedIn) {
    await signInStaff(page, surface, phone);
    await context.storageState({ path: stateFile });
  }
  return { page, context, errors };
}
