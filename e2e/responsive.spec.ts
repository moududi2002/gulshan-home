import { expect, test } from "@playwright/test";
import { chooseArea, newPage } from "./support/helpers";

/** No horizontal scrolling and tappable controls at the widths we design for. */
const WIDTHS = [
  { width: 360, height: 800 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
];
const PAGES = [
  "/",
  "/shop",
  "/c/rice-lentils-essentials",
  "/p/demo-miniket-rice",
  "/search?q=dal",
  "/cart",
  "/login",
  "/delivery-area",
  "/offers",
  "/contact",
  "/faq",
  "/privacy",
];

for (const vp of WIDTHS) {
  test(`pages fit ${vp.width}px`, async ({ browser }, info) => {
    const { page, context } = await newPage(browser, vp);
    await chooseArea(page);
    for (const path of PAGES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement;
        const wide = [...document.querySelectorAll("body *")]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            const s = getComputedStyle(el);
            return (
              r.width > 0 &&
              r.right > doc.clientWidth + 1 &&
              s.position !== "fixed" &&
              !el.closest("[data-scroll-x]")
            );
          })
          .slice(0, 3)
          .map(
            (el) =>
              el.tagName.toLowerCase() +
              (el.className ? "." + String(el.className).split(" ").slice(0, 2).join(".") : ""),
          );
        return { scroll: doc.scrollWidth - doc.clientWidth, wide };
      });
      expect(
        overflow.scroll,
        `${path} at ${vp.width}px scrolls sideways (${overflow.wide.join(", ")})`,
      ).toBeLessThanOrEqual(0);

      if (vp.width < 768) {
        const small = await page.evaluate(() =>
          [...document.querySelectorAll("main button, main a[href], header button, header a[href]")]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              // A card link stretched over the whole card with ::after is as big as the card.
              const stretched = getComputedStyle(el, "::after").position === "absolute";
              // WCAG 2.5.8 "inline" exception: a link inside a sentence is sized by its line of text.
              const inSentence =
                el.tagName === "A" &&
                getComputedStyle(el).display === "inline" &&
                (el.parentElement?.textContent?.trim().length ?? 0) > (el.textContent?.trim().length ?? 0);
              return (
                r.width > 0 && r.height > 0 && !stretched && !inSentence && (r.height < 24 || r.width < 24)
              );
            })
            .map((el) => (el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 30)),
        );
        expect(small, `${path}: controls smaller than 24px (WCAG 2.5.8)`).toEqual([]);
      }
      await info.attach(`${vp.width}${path.replace(/[/?=]/g, "_")}.png`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png",
      });
    }
    await context.close();
  });
}
