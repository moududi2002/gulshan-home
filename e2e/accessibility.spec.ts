import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { chooseArea, DESKTOP, newPage, PHONE, placeCodOrder } from "./support/helpers";

/** X-03: no serious or critical axe violations (WCAG 2.2 AA rules) on the key pages. */
async function audit(page: Page, label: string) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    // Google's map iframe and canvas are not ours to fix.
    .exclude("[aria-roledescription='map']")
    .analyze();
  const bad = result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${label}: ${v.id} (${v.impact}) ${v.nodes.length}× e.g. ${v.nodes[0]?.target.join(" ")}`);
  expect(bad, `${label} accessibility`).toEqual([]);
}

const PUBLIC_PAGES = [
  ["home", "/"],
  ["all products", "/shop"],
  ["category", "/c/fruits-vegetables"],
  ["product", "/p/demo-miniket-rice"],
  ["search", "/search?q=rice"],
  ["empty search", "/search?q=zzzz"],
  ["delivery area", "/delivery-area"],
  ["sign in", "/login"],
  ["ops sign in", "/ops/login"],
  ["store sign in", "/store/login"],
  ["rider sign in", "/rider/login"],
  ["admin sign in", "/admin/login"],
  ["support sign in", "/support/login"],
  ["offers", "/offers"],
  ["contact (signed out)", "/contact"],
  ["about", "/about"],
  ["faq", "/faq"],
  ["privacy", "/privacy"],
  ["terms", "/terms"],
] as const;

for (const viewport of [PHONE, DESKTOP]) {
  test(`public pages at ${viewport.width}px`, async ({ browser }) => {
    const { page, context } = await newPage(browser, viewport);
    await chooseArea(page);
    for (const [label, path] of PUBLIC_PAGES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await audit(page, label);
    }
    await context.close();
  });
}

test("cart, checkout, account and order pages", async ({ browser }) => {
  const { page, context } = await newPage(browser, PHONE);
  const { orderId } = await placeCodOrder(page);
  await audit(page, "order");
  for (const [label, path] of [
    ["orders", "/account/orders"],
    ["account", "/account"],
    ["order again", `/account/orders/${orderId}`],
    ["contact (signed in)", `/contact?order=${orderId}`],
    ["support list", "/account/support"],
    ["wishlist", "/account/wishlist"],
  ] as const) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await audit(page, label);
  }
  await page.goto("/c/rice-lentils-essentials");
  await page
    .getByRole("button", { name: /^Add Iodised salt/ })
    .first()
    .click();
  await page.goto("/cart");
  await page.waitForLoadState("networkidle");
  await audit(page, "cart");
  await page.goto("/checkout");
  await page.waitForLoadState("networkidle");
  await audit(page, "checkout");
  await context.close();
});

test("keyboard: every stop shows focus and Add to cart works from the keyboard", async ({ browser }) => {
  const { page, context } = await newPage(browser, DESKTOP);
  await chooseArea(page);
  await page.goto("/c/rice-lentils-essentials");
  await page.waitForLoadState("networkidle");
  // Start from the top of the document, as a keyboard user arriving on the page does.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  let reached = false;
  for (let i = 0; i < 40 && !reached; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      // Next's development overlay (absent in production) is not part of our UI.
      if (el.tagName === "NEXTJS-PORTAL") return { name: "next-dev-overlay", shown: true };
      // The ring may be drawn on the element or on its card (e.g. :has(a:focus-visible)).
      let shown = false;
      for (let n: HTMLElement | null = el, i = 0; n && i < 6 && !shown; n = n.parentElement, i++) {
        const s = getComputedStyle(n);
        shown = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none";
      }
      return { name: `${el.tagName} ${el.getAttribute("aria-label") ?? el.textContent ?? ""}`, shown };
    });
    expect(info, "something has focus").not.toBeNull();
    expect(info!.shown, `focus visible on "${info!.name.trim().slice(0, 40)}"`).toBe(true);
    reached = /^BUTTON Add /.test(info!.name.trim());
  }
  expect(reached, "an Add button is reachable by Tab").toBe(true);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /Increase|Remove|Decrease/ }).first()).toBeVisible();
  await context.close();
});
