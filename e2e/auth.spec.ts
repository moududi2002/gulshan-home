import { expect, test } from "@playwright/test";
import { expectNoErrors, logMark, newCustomerPhone, newPage, readCode } from "./support/helpers";

// J-01: phone sign-in.
test("customer sign-in rejects a wrong code, accepts the right one and sets a safe cookie", async ({
  browser,
}) => {
  const { page, context, errors } = await newPage(browser);
  const phone = newCustomerPhone();
  await page.goto("/login?next=/account");
  await page.getByLabel("Mobile number").fill(phone);
  const since = logMark();
  await page.getByRole("button", { name: "Send code" }).click();
  const code = await readCode("+880" + phone.slice(1), since);
  const wrong = code === "000000" ? "111111" : "000000";

  await page.getByLabel("6-digit code").fill(wrong);
  await page.getByRole("button", { name: "Sign in" }).click();
  const field = page.getByLabel("6-digit code");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  // The error is tied to the field and announced (aria-live), not only coloured.
  await expect(field).toHaveAccessibleDescription(/wrong or has expired/);
  expect(new URL(page.url()).pathname).toBe("/login");

  await page.getByLabel("6-digit code").fill(code);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => u.pathname === "/account");

  const session = (await context.cookies()).find((c) => c.name === "__Host-gh_session");
  expect(session, "session cookie").toBeTruthy();
  expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
  expectNoErrors(errors);
  await context.close();
});

test("signed-out visitors are sent to sign in before account pages", async ({ browser }) => {
  const { page, context } = await newPage(browser);
  await page.goto("/account");
  await expect(page.getByLabel("Mobile number")).toBeVisible();
  await context.close();
});
