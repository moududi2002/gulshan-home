import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as couponsPost } from "@/app/api/v1/admin/coupons/route";
import { GET as businessGet, PUT as businessPut } from "@/app/api/v1/admin/settings/business-profile/route";
import { DELETE as wishDelete, PUT as wishPut } from "@/app/api/v1/me/wishlist/[productId]/route";
import { GET as wishGet } from "@/app/api/v1/me/wishlist/route";
import { SESSION_COOKIE, type Surface } from "../../auth/policy";
import { createSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import {
  auditLogs,
  categories,
  products,
  productVariants,
  roles,
  sessions,
  userRoles,
  users,
} from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb, testPhone } from "../../db/test/helpers";
import { getOffers } from "../../web/offers";
import { getBusinessProfile } from "../settings/settings.service";
import { wishlistProducts } from "./wishlist.service";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";

async function user(role: string, surface: Surface, mfa = false) {
  const [u] = await db.insert(users).values({ phone: testPhone() }).returning();
  const [r] = await db.select().from(roles).where(eq(roles.key, role));
  await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  const s = await createSession(db, { userId: u.id, surface, ip: null, userAgent: null });
  if (mfa) await db.update(sessions).set({ mfaVerifiedAt: new Date() }).where(eq(sessions.id, s.sessionId));
  return { userId: u.id, cookie: `${SESSION_COOKIE}=${s.token}` };
}
const send = (method: string, cookie: string, body?: unknown) =>
  new Request(`${ORIGIN}/x`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const pid = (productId: string) => ({ params: Promise.resolve({ productId }) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = async (res: Response) => (await res.json()) as Record<string, any>;

let catId: string;
async function product(slug: string, pricePaisa: number, compareAtPaisa: number | null = null) {
  const [p] = await db
    .insert(products)
    .values({ categoryId: catId, slug, nameEn: slug, nameBn: slug })
    .returning();
  await db.insert(productVariants).values({
    productId: p.id,
    sku: `SKU-${slug}`,
    label: "1 pc",
    netQty: 1,
    unit: "pc",
    pricePaisa,
    compareAtPaisa,
  });
  return p.id;
}

beforeAll(async () => {
  await seedReferenceData(db);
  [{ id: catId }] = await db.select().from(categories).where(eq(categories.slug, "snacks-beverages"));
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("wishlist", () => {
  it("saves, lists and removes products; hidden products drop out of the list", async () => {
    const c = await user("customer", "shop");
    const a = await product("wish-a", 5_000);
    const b = await product("wish-b", 7_000);
    expect((await wishPut(send("PUT", c.cookie), pid(a))).status).toBe(200);
    expect((await wishPut(send("PUT", c.cookie), pid(a))).status).toBe(200); // twice is fine
    await wishPut(send("PUT", c.cookie), pid(b));
    expect((await read(await wishGet(send("GET", c.cookie)))).productIds).toEqual([b, a]);

    await db.update(products).set({ isActive: false }).where(eq(products.id, b));
    expect((await wishlistProducts(db, c.userId)).map((p) => p.id)).toEqual([a]);
    expect((await wishPut(send("PUT", c.cookie), pid(b))).status).toBe(404);

    expect((await wishDelete(send("DELETE", c.cookie), pid(a))).status).toBe(200);
    expect((await read(await wishGet(send("GET", c.cookie)))).productIds).toEqual([b]);
    expect((await wishPut(send("PUT", ""), pid(a))).status).toBe(401);
  });
});

describe("offers page data", () => {
  it("shows only real price drops and coupons the admin chose to list", async () => {
    const drop = await product("offer-drop", 8_000, 10_000);
    const plain = await product("offer-plain", 8_000);
    const admin = await user("admin", "admin", true);
    const window = {
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 86_400_000).toISOString(),
    };
    for (const [code, showOnOffers] of [
      ["PUBLIC20", true],
      ["PRIVATE20", false],
    ] as const)
      expect(
        (
          await couponsPost(
            send("POST", admin.cookie, { ...window, code, type: "flat", amountPaisa: 2_000, showOnOffers }),
          )
        ).status,
      ).toBe(201);
    const offers = await getOffers(db, undefined);
    const ids = offers.products.map((p) => p.id);
    expect(ids).toContain(drop);
    expect(ids).not.toContain(plain);
    const codes = offers.coupons.map((c) => c.code);
    expect(codes).toContain("PUBLIC20");
    expect(codes).not.toContain("PRIVATE20");
  });
});

describe("business details", () => {
  it("lets an admin set them, validates phone numbers and keeps an audit trail", async () => {
    const admin = await user("admin", "admin", true);
    const details = {
      tradeName: "Gulshan Home",
      legalName: "Gulshan Home Ltd.",
      address: "House 1, Road 2, Banani, Dhaka",
      tradeLicenseNo: null,
      supportPhone: "+8801711000000",
      whatsappPhone: null,
      supportEmail: "help@gulshanhome.test",
      policiesUpdatedOn: "2026-12-18",
    };
    expect((await businessPut(send("PUT", admin.cookie, { ...details, supportPhone: "01711" }))).status).toBe(
      400,
    );
    expect((await businessPut(send("PUT", admin.cookie, { ...details, extra: 1 }))).status).toBe(400);
    expect((await businessPut(send("PUT", admin.cookie, details))).status).toBe(200);
    expect(await getBusinessProfile(db)).toEqual(details);
    expect((await read(await businessGet(send("GET", admin.cookie)))).profile).toEqual(details);
    expect(await db.$count(auditLogs, eq(auditLogs.action, "settings.business_profile"))).toBe(1);

    const customer = await user("customer", "shop");
    expect((await businessPut(send("PUT", customer.cookie, details))).status).toBe(401);
  });
});
