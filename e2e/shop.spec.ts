import { expect, test } from "@playwright/test";
import { chooseArea, expectNoErrors, newPage } from "./support/helpers";

// J-02: browse, search (English and Bangla), product page; J-06: out-of-area location.
test("browse a category, search in English and Bangla, open a product", async ({ browser }) => {
  const { page, context, errors } = await newPage(browser);
  await chooseArea(page);

  await page.goto("/c/rice-lentils-essentials");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Rice/);
  await expect(page.getByRole("button", { name: /^Add Miniket rice/ }).first()).toBeVisible();

  await page.goto("/search?q=rice");
  await expect(page.getByRole("link", { name: /Miniket rice/ }).first()).toBeVisible();
  await page.goto("/search?q=" + encodeURIComponent("ডাল"));
  await expect(page.getByRole("link", { name: /Masoor dal/ }).first()).toBeVisible();

  await page.goto("/p/demo-miniket-rice");
  await expect(page.getByRole("heading", { level: 1, name: /Miniket rice/ })).toBeVisible();
  await expect(page.getByText(/৳\d/).first()).toBeVisible();
  expectNoErrors(errors);
  await context.close();
});

test("a location outside the service areas is not offered delivery", async ({ request }) => {
  // Motijheel, well outside Gulshan 1, Gulshan 2 and Banani.
  const outside = await request.get("/api/v1/zones/locate?lat=23.7330&lng=90.4172");
  expect(outside.ok()).toBe(true);
  expect((await outside.json()).zone).toBeNull();
  // Bad coordinates are refused, not guessed.
  expect((await request.get("/api/v1/zones/locate?lat=999&lng=90.4")).status()).toBe(400);
});
