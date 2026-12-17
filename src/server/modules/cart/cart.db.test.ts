import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as verifyPost } from "@/app/api/v1/auth/otp/verify/route";
import { DELETE as cartDelete, GET as cartGet, PUT as cartPut } from "@/app/api/v1/cart/route";
import { PUT as itemPut } from "@/app/api/v1/cart/items/route";
import { requestOtp } from "../../auth/otp.service";
import { SESSION_COOKIE } from "../../auth/policy";
import type { SmsSender } from "../../auth/sms";
import { closeDb } from "../../db/client";
import {
  carts,
  categories,
  products,
  productVariants,
  serviceZones,
  storeOffers,
  stores,
  systemSettings,
} from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb, testPhone } from "../../db/test/helpers";
import { CART_COOKIE } from "../../http/cookies";
import { pruneExpiredGuestCarts } from "./cart.service";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";
let ip = 0;

const req = (method: string, path: string, cookie = "", body?: unknown, origin = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      origin,
      cookie,
      "x-real-ip": `10.1.0.${++ip % 250}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = async (res: Response) => (await res.json()) as Record<string, any>;
const cookieFrom = (res: Response) => {
  const c = res.headers.getSetCookie().find((h) => h.startsWith(`${CART_COOKIE}=`));
  return c ? c.split(";")[0] : null;
};

let rice: string; // max 4 per order
let riceBig: string;
let oil: string;
let bananiStore: string;

beforeAll(async () => {
  await seedReferenceData(db);
  const [cat] = await db.select().from(categories).where(eq(categories.slug, "rice-lentils-essentials"));
  const [p] = await db
    .insert(products)
    .values({ categoryId: cat.id, slug: "cart-test-rice", nameEn: "Chinigura Rice", nameBn: "চিনিগুড়া চাল" })
    .returning();
  const vs = await db
    .insert(productVariants)
    .values([
      {
        productId: p.id,
        sku: "CT-RICE-1",
        label: "1 kg",
        netQty: 1,
        unit: "kg",
        pricePaisa: 14_000,
        maxPerOrder: 4,
      },
      { productId: p.id, sku: "CT-RICE-5", label: "5 kg", netQty: 5, unit: "kg", pricePaisa: 65_000 },
      { productId: p.id, sku: "CT-OIL-1", label: "1 l", netQty: 1, unit: "l", pricePaisa: 19_000 },
    ])
    .returning();
  [rice, riceBig, oil] = vs.map((v) => v.id);
  const [banani] = await db.select().from(serviceZones).where(eq(serviceZones.code, "BANANI"));
  const [s] = await db
    .insert(stores)
    .values({
      zoneId: banani.id,
      slug: "cart-test-store",
      name: "Banani Store",
      addressText: "Road 11",
      status: "active",
    })
    .returning();
  bananiStore = s.id;
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("guest cart", () => {
  let guest: string;

  it("creates a guest cart on the first add and sets a secure cookie", async () => {
    expect((await read(await cartGet(req("GET", "/api/v1/cart")))).cart.lines).toEqual([]);

    const res = await itemPut(req("PUT", "/api/v1/cart/items", "", { variantId: rice, quantity: 2 }));
    expect(res.status).toBe(200);
    const raw = res.headers.getSetCookie().join("\n");
    expect(raw).toMatch(/HttpOnly/);
    expect(raw).toMatch(/Secure/);
    expect(raw).toMatch(/SameSite=Lax/);
    guest = cookieFrom(res)!;
    const { cart } = await read(res);
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]).toMatchObject({
      quantity: 2,
      unitPricePaisa: 14_000,
      lineTotalPaisa: 28_000,
      issues: [],
    });
    expect(cart.estimate).toBeNull(); // no zone yet
    expect(cart.canCheckout).toBe(false);

    // the token itself is never stored
    const token = guest.split("=")[1];
    expect(await db.$count(carts, eq(carts.guestTokenHash, token))).toBe(0);
  });

  it("shows stock problems for the chosen zone and a fee estimate from the zone pricing", async () => {
    const res = await read(await cartPut(req("PUT", "/api/v1/cart", guest, { zone: "BANANI" })));
    expect(res.cart.zone.code).toBe("BANANI");
    expect(res.cart.lines[0].issues).toEqual(["out_of_stock"]);
    expect(res.cart.canCheckout).toBe(false);

    await db
      .insert(storeOffers)
      .values({ storeId: bananiStore, variantId: rice, costPricePaisa: 12_000, stockQty: 10 });
    const { cart } = await read(await cartGet(req("GET", "/api/v1/cart", guest)));
    expect(cart.lines[0].issues).toEqual([]);
    // ৳280 items: below ৳500 → ৳30 small-order fee, plus ৳60 delivery (seeded owner decisions)
    expect(cart.estimate).toMatchObject({
      itemsSubtotalPaisa: 28_000,
      deliveryFeePaisa: 6_000,
      smallOrderFeePaisa: 3_000,
      grandTotalPaisa: 37_000,
      codAvailable: true,
    });
    expect(cart.canCheckout).toBe(true);
    expect(JSON.stringify(cart)).not.toMatch(/cost|12000|Banani Store/);
  });

  it("enforces per-item limits, substitutes and removal", async () => {
    expect(
      (await itemPut(req("PUT", "/api/v1/cart/items", guest, { variantId: rice, quantity: 5 }))).status,
    ).toBe(400);
    const missing = await itemPut(
      req("PUT", "/api/v1/cart/items", guest, {
        variantId: "01a28566-6c99-71bb-9515-0f6f343025f8",
        quantity: 1,
      }),
    );
    expect(missing.status).toBe(404);
    const noSub = await itemPut(
      req("PUT", "/api/v1/cart/items", guest, {
        variantId: oil,
        quantity: 1,
        substitutionPreference: "specific_item",
      }),
    );
    expect(noSub.status).toBe(400);
    const withSub = await read(
      await itemPut(
        req("PUT", "/api/v1/cart/items", guest, {
          variantId: oil,
          quantity: 1,
          substitutionPreference: "specific_item",
          substituteVariantId: riceBig,
        }),
      ),
    );
    expect(withSub.cart.lines.find((l: { variantId: string }) => l.variantId === oil)).toMatchObject({
      substitutionPreference: "specific_item",
      substituteVariantId: riceBig,
      issues: ["out_of_stock"],
    });
    const removed = await read(
      await itemPut(req("PUT", "/api/v1/cart/items", guest, { variantId: oil, quantity: 0 })),
    );
    expect(removed.cart.lines).toHaveLength(1);
  });

  it("caps the number of different items from the cart setting", async () => {
    await db
      .update(systemSettings)
      .set({ value: { maxLines: 1, guestCartDays: 30 } })
      .where(eq(systemSettings.key, "cart"));
    try {
      const res = await itemPut(req("PUT", "/api/v1/cart/items", guest, { variantId: oil, quantity: 1 }));
      expect(res.status).toBe(400);
      // changing an existing line is still allowed
      expect(
        (await itemPut(req("PUT", "/api/v1/cart/items", guest, { variantId: rice, quantity: 3 }))).status,
      ).toBe(200);
    } finally {
      await db
        .update(systemSettings)
        .set({ value: { maxLines: 50, guestCartDays: 30 } })
        .where(eq(systemSettings.key, "cart"));
    }
  });

  it("flags hidden products instead of silently dropping them", async () => {
    await db.update(productVariants).set({ isActive: false }).where(eq(productVariants.id, rice));
    const { cart } = await read(await cartGet(req("GET", "/api/v1/cart", guest)));
    expect(cart.lines[0].issues).toEqual(["unavailable"]);
    expect(cart.itemsSubtotalPaisa).toBe(0);
    expect(cart.canCheckout).toBe(false);
    await db.update(productVariants).set({ isActive: true }).where(eq(productVariants.id, rice));
  });

  it("refuses cross-site writes", async () => {
    const res = await itemPut(
      req("PUT", "/api/v1/cart/items", guest, { variantId: rice, quantity: 1 }, "https://evil.example"),
    );
    expect(res.status).toBe(403);
  });

  it("merges into the customer's cart at sign-in, capped at the item limit", async () => {
    // The customer already has 2 × rice in their own cart from another device.
    const phone = testPhone();
    const sms: SmsSender & { code?: string } = {
      async send(_to, text) {
        sms.code = text.match(/\b(\d{6})\b/)![1];
        return {};
      },
    };
    const meta = { ip: "10.2.0.1", userAgent: "vitest", requestId: "t" };
    const first = await requestOtp(db, sms, { phone, purpose: "login" }, meta);
    const login1 = await verifyPost(
      req("POST", "/api/v1/auth/otp/verify", "", { phone, challengeId: first.challengeId, code: sms.code }),
    );
    const session1 = login1.headers
      .getSetCookie()
      .find((c) => c.startsWith(SESSION_COOKIE))!
      .split(";")[0];
    await itemPut(req("PUT", "/api/v1/cart/items", session1, { variantId: rice, quantity: 2 }));

    // Guest (3 × rice, zone Banani) signs in: 2 + 3 capped at the limit of 4.
    const second = await requestOtp(
      db,
      sms,
      { phone, purpose: "login" },
      meta,
      new Date(Date.now() + 61_000),
    );
    const login2 = await verifyPost(
      req("POST", "/api/v1/auth/otp/verify", guest, {
        phone,
        challengeId: second.challengeId,
        code: sms.code,
      }),
    );
    expect(login2.status).toBe(200);
    expect(login2.headers.getSetCookie().some((c) => c.startsWith(`${CART_COOKIE}=;`))).toBe(true);
    const session2 = login2.headers
      .getSetCookie()
      .find((c) => c.startsWith(SESSION_COOKIE))!
      .split(";")[0];

    const { cart } = await read(await cartGet(req("GET", "/api/v1/cart", session2)));
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0].quantity).toBe(4);
    expect(cart.zone.code).toBe("BANANI");
    // the guest cart is gone
    expect((await read(await cartGet(req("GET", "/api/v1/cart", guest)))).cart.id).toBeNull();

    const cleared = await read(await cartDelete(req("DELETE", "/api/v1/cart", session2)));
    expect(cleared.cart.lines).toEqual([]);
    expect(cleared.cart.zone.code).toBe("BANANI");
  });

  it("ignores and prunes expired guest carts", async () => {
    const res = await itemPut(req("PUT", "/api/v1/cart/items", "", { variantId: oil, quantity: 1 }));
    const c = cookieFrom(res)!;
    const { cart } = await read(res);
    await db
      .update(carts)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(carts.id, cart.id));
    expect((await read(await cartGet(req("GET", "/api/v1/cart", c)))).cart.id).toBeNull();
    expect(await pruneExpiredGuestCarts(db)).toBeGreaterThanOrEqual(1);
    expect(await db.$count(carts, eq(carts.id, cart.id))).toBe(0);
  });
});
