# Playwright Guide for Gulshan Home

Check the current Playwright docs (playwright.dev) for API changes before upgrading.

## Setup (once, when the app exists)
```bash
pnpm add -D @playwright/test @axe-core/playwright
pnpm exec playwright install --with-deps chromium webkit
```

`playwright.config.ts` essentials:
```ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: [['html', { open: 'never' }], ['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    locale: 'en-BD',
    timezoneId: 'Asia/Dhaka',
  },
  projects: [
    { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'] } },
    { name: 'desktop-safari', use: { ...devices['Desktop Safari'] } },
    { name: 'mobile-android', use: { ...devices['Pixel 7'] } },
    { name: 'mobile-iphone', use: { ...devices['iPhone 14'] } },
  ],
  webServer: { command: 'pnpm dev', url: 'http://localhost:3000', reuseExistingServer: !process.env.CI },
});
```

## Conventions
- Folder per surface: `e2e/customer/`, `e2e/admin/`, `e2e/ops/`, `e2e/store/`, `e2e/rider/`.
- Locators: `getByRole` > `getByLabel` > `getByTestId`. No CSS/XPath tied to styling.
- Auth: log in once per role in a `setup` project and save `storageState` per role (`e2e/.auth/customer.json`, git-ignored). Test OTP comes from a test-only endpoint or seeded fixed code that exists **only** in the test environment.
- Data: reset and seed the test DB before the run (`pnpm db:seed:test`); each test creates what it needs via API helpers.
- Payments: sandbox gateway or a mocked provider adapter in test env; include failure and duplicate-callback cases.
- No `waitForTimeout`; use web-first assertions (`await expect(locator).toBeVisible()`).

## Example: add to cart and checkout (COD)
```ts
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.use({ storageState: 'e2e/.auth/customer.json' });

test('customer can order with cash on delivery in Gulshan 2', async ({ page }) => {
  await page.goto('/category/rice-and-grains');
  const card = page.getByRole('article', { name: /Miniket Rice 5 kg/ });
  await card.getByRole('button', { name: 'Add to cart' }).click();
  await expect(card.getByRole('spinbutton', { name: 'Quantity' })).toHaveValue('1');

  await page.getByRole('link', { name: /Cart/ }).click();
  await page.getByRole('button', { name: 'Checkout' }).click();
  await page.getByRole('radio', { name: /Home — Gulshan 2/ }).check();
  await page.getByRole('radio', { name: /Cash on Delivery/ }).check();
  await page.getByRole('button', { name: 'Place order' }).click();

  await expect(page.getByRole('heading', { name: /Order confirmed/ })).toBeVisible();
  await expect(page.getByText(/GH-\d{6}-\d{4}/)).toBeVisible();

  const a11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(a11y.violations.filter(v => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual([]);
});
```

## Example: IDOR check
```ts
test('customer cannot view another customer order', async ({ request }) => {
  const res = await request.get(`/api/orders/${process.env.OTHER_USER_ORDER_ID}`);
  expect([403, 404]).toContain(res.status());
});
```

## Visual regression
```ts
await expect(page).toHaveScreenshot('home-360.png', { fullPage: true, maxDiffPixelRatio: 0.01 });
```
Mask dynamic content (timers, prices on sale) with `mask: [...]`. Update baselines only after reviewing the diff.

## Commands
```bash
pnpm exec playwright test                       # all
pnpm exec playwright test e2e/customer --project=mobile-iphone
pnpm exec playwright test --last-failed         # re-run only failures while fixing
pnpm exec playwright show-report
```
