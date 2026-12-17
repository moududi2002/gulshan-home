import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DELETE as deleteImage } from "@/app/api/v1/admin/catalog/images/[id]/route";
import { POST as postCategory } from "@/app/api/v1/admin/catalog/categories/route";
import { PATCH as patchCategory } from "@/app/api/v1/admin/catalog/categories/[id]/route";
import { GET as adminProducts, POST as postProduct } from "@/app/api/v1/admin/catalog/products/route";
import { PATCH as patchProduct } from "@/app/api/v1/admin/catalog/products/[id]/route";
import { POST as postImage } from "@/app/api/v1/admin/catalog/products/[id]/images/route";
import { POST as postVariant } from "@/app/api/v1/admin/catalog/products/[id]/variants/route";
import { PATCH as patchVariant } from "@/app/api/v1/admin/catalog/variants/[id]/route";
import { GET as getCategories } from "@/app/api/v1/catalog/categories/route";
import { GET as getProducts } from "@/app/api/v1/catalog/products/route";
import { GET as getProduct } from "@/app/api/v1/catalog/products/[slug]/route";
import { SESSION_COOKIE, type Surface } from "../../auth/policy";
import { createSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import {
  auditLogs,
  categories,
  roles,
  serviceZones,
  sessions,
  storeOffers,
  stores,
  userRoles,
  users,
} from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb, testPhone } from "../../db/test/helpers";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";
let admin: string;
let gulshan1: string;
let banani: string;

async function login(role: string, surface: Surface, mfa = true) {
  const [u] = await db.insert(users).values({ phone: testPhone() }).returning();
  const [r] = await db.select().from(roles).where(eq(roles.key, role));
  await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  const s = await createSession(db, { userId: u.id, surface, ip: null, userAgent: null });
  if (mfa) await db.update(sessions).set({ mfaVerifiedAt: new Date() }).where(eq(sessions.id, s.sessionId));
  return `${SESSION_COOKIE}=${s.token}`;
}

const send = (method: string, path: string, cookie: string, body?: unknown, origin = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "content-type": "application/json", origin, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const params = <P>(p: P) => ({ params: Promise.resolve(p) });
const pub = (path: string) => new Request(`${ORIGIN}${path}`, { headers: { "x-real-ip": "10.0.0.9" } });
const body = async (res: Response) => (await res.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const lentils = (slug: string, categoryId: string) => ({
  categoryId,
  slug,
  nameEn: "Red Lentils (Masoor Dal)",
  nameBn: "মসুর ডাল",
  searchTerms: ["masur", "daal"],
  variants: [
    { sku: `${slug}-1kg`, label: "1 kg", netQty: 1, unit: "kg", pricePaisa: 14_000, compareAtPaisa: 15_500 },
    { sku: `${slug}-500g`, label: "500 g", netQty: 500, unit: "g", pricePaisa: 7_500, sortOrder: 1 },
  ],
  images: [{ url: "https://images.unsplash.com/photo-dal", altEn: "Red lentils", sourceCredit: "Unsplash" }],
});

let categoryId: string;
let productId: string;
let variantIds: string[];

beforeAll(async () => {
  await seedReferenceData(db);
  admin = await login("admin", "admin");
  const zs = await db.select().from(serviceZones);
  gulshan1 = zs.find((z) => z.code === "GULSHAN_1")!.id;
  banani = zs.find((z) => z.code === "BANANI")!.id;
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("admin catalog API", () => {
  it("creates a sub-category and a product with variants and images, all audited", async () => {
    const [root] = await db.select().from(categories).where(eq(categories.slug, "rice-lentils-essentials"));
    const cat = await postCategory(
      send("POST", "/api/v1/admin/catalog/categories", admin, {
        parentId: root.id,
        slug: "lentils",
        nameEn: "Lentils",
        nameBn: "ডাল",
      }),
    );
    expect(cat.status).toBe(201);
    const created = (await body(cat)).category;
    categoryId = created.id;
    expect(created.depth).toBe(2);

    const res = await postProduct(
      send("POST", "/api/v1/admin/catalog/products", admin, lentils("masoor-dal", categoryId)),
    );
    expect(res.status).toBe(201);
    const { product } = await body(res);
    productId = product.id;
    variantIds = product.variants.map((v: { id: string }) => v.id);
    expect(product.variants).toHaveLength(2);
    expect(product.images).toHaveLength(1);

    const logs = await db.select().from(auditLogs).where(eq(auditLogs.targetId, productId));
    expect(logs.map((l) => l.action)).toEqual(["catalog.product.created"]);
  });

  it("rejects duplicates, deep trees and bad prices with clear 4xx answers", async () => {
    const dup = await postProduct(
      send("POST", "/api/v1/admin/catalog/products", admin, lentils("masoor-dal", categoryId)),
    );
    expect(dup.status).toBe(409);

    const l3 = await body(
      await postCategory(
        send("POST", "/api/v1/admin/catalog/categories", admin, {
          parentId: categoryId,
          slug: "l3",
          nameEn: "L3",
          nameBn: "ল৩",
        }),
      ),
    );
    const l4 = await postCategory(
      send("POST", "/api/v1/admin/catalog/categories", admin, {
        parentId: l3.category.id,
        slug: "l4",
        nameEn: "L4",
        nameBn: "ল৪",
      }),
    );
    expect(l4.status).toBe(400);
    expect((await body(l4)).error.message).toMatch(/3 levels/);

    // compare-at must stay above the stored price, even when only compare-at is sent
    const bad = await patchVariant(
      send("PATCH", `/api/v1/admin/catalog/variants/${variantIds[0]}`, admin, { compareAtPaisa: 10_000 }),
      params({ id: variantIds[0] }),
    );
    expect(bad.status).toBe(400);

    const missing = await patchProduct(
      send("PATCH", "/api/v1/admin/catalog/products/not-a-uuid", admin, { nameEn: "x" }),
      params({ id: "not-a-uuid" }),
    );
    expect(missing.status).toBe(404);
  });

  it("audits a price change separately and never resets unsent fields", async () => {
    const res = await patchVariant(
      send("PATCH", `/api/v1/admin/catalog/variants/${variantIds[0]}`, admin, { pricePaisa: 14_500 }),
      params({ id: variantIds[0] }),
    );
    expect(res.status).toBe(200);
    const { variant } = await body(res);
    expect(variant.pricePaisa).toBe(14_500);
    expect(variant.soldBy).toBe("unit");
    const [log] = await db
      .select()
      .from(auditLogs)
      .where(
        and(eq(auditLogs.targetId, variantIds[0]), eq(auditLogs.action, "catalog.variant.price_changed")),
      );
    expect(log.before).toEqual({ pricePaisa: 14_000 });
    expect(log.after).toEqual({ pricePaisa: 14_500 });

    const added = await postVariant(
      send("POST", `/api/v1/admin/catalog/products/${productId}/variants`, admin, {
        sku: "masoor-dal-2kg",
        label: "2 kg",
        netQty: 2,
        unit: "kg",
        pricePaisa: 27_000,
        sortOrder: 2,
      }),
      params({ id: productId }),
    );
    expect(added.status).toBe(201);
  });

  it("adds and removes images", async () => {
    const res = await postImage(
      send("POST", `/api/v1/admin/catalog/products/${productId}/images`, admin, {
        url: "https://images.unsplash.com/photo-dal-2",
        altEn: "Lentils in a bowl",
        sortOrder: 5,
      }),
      params({ id: productId }),
    );
    expect(res.status).toBe(201);
    const id = (await body(res)).image.id;
    expect((await deleteImage(send("DELETE", `/x/${id}`, admin), params({ id }))).status).toBe(200);
    expect((await deleteImage(send("DELETE", `/x/${id}`, admin), params({ id }))).status).toBe(404);
  });

  it("allows only admins with two-factor on a same-origin request", async () => {
    const payload = lentils("other-dal", categoryId);
    const path = "/api/v1/admin/catalog/products";
    expect((await postProduct(send("POST", path, admin, payload, "https://evil.example"))).status).toBe(403);
    expect(
      (await postProduct(send("POST", path, await login("admin", "admin", false), payload))).status,
    ).toBe(401);
    expect((await postProduct(send("POST", path, await login("ops_manager", "admin"), payload))).status).toBe(
      403,
    );
    expect((await postProduct(send("POST", path, await login("customer", "shop"), payload))).status).toBe(
      401,
    );
    const list = await adminProducts(
      new Request(`${ORIGIN}${path}?q=masoor`, { headers: { cookie: admin } }),
    );
    expect((await body(list)).total).toBe(1);
  });
});

describe("public catalog API", () => {
  it("returns the active category tree with the new sub-category", async () => {
    const { categories: tree } = await body(await getCategories(pub("/api/v1/catalog/categories")));
    const rice = tree.find((c: { slug: string }) => c.slug === "rice-lentils-essentials");
    expect(rice.children.map((c: { slug: string }) => c.slug)).toContain("lentils");
  });

  it("finds products by English, Bangla and transliterated names, and by parent category", async () => {
    for (const q of ["lentil", "মসুর", "masur", "MASOOR"]) {
      const res = await body(await getProducts(pub(`/api/v1/catalog/products?q=${encodeURIComponent(q)}`)));
      expect(
        res.items.map((p: { slug: string }) => p.slug),
        q,
      ).toContain("masoor-dal");
    }
    const wild = await body(await getProducts(pub(`/api/v1/catalog/products?q=${encodeURIComponent("%%")}`)));
    expect(wild.total).toBe(0);
    const byParent = await body(
      await getProducts(pub("/api/v1/catalog/products?category=rice-lentils-essentials")),
    );
    const dal = byParent.items.find((p: { slug: string }) => p.slug === "masoor-dal");
    expect(dal.fromPricePaisa).toBe(7_500);
    expect(dal.available).toBeNull();
    const other = await body(await getProducts(pub("/api/v1/catalog/products?category=bakery")));
    expect(other.items.map((p: { slug: string }) => p.slug)).not.toContain("masoor-dal");
  });

  it("shows availability per zone without exposing stores or cost prices", async () => {
    const url = "/api/v1/catalog/products/masoor-dal?zone=GULSHAN_1";
    const none = await body(await getProduct(pub(url), params({ slug: "masoor-dal" })));
    expect(none.product.available).toBe(false);

    const [store] = await db
      .insert(stores)
      .values({
        zoneId: gulshan1,
        slug: "g1-grocer",
        name: "G1 Grocer",
        addressText: "Road 11",
        status: "active",
      })
      .returning();
    const [offer] = await db
      .insert(storeOffers)
      .values({ storeId: store.id, variantId: variantIds[1], costPricePaisa: 6_000, stockQty: 3 })
      .returning();

    const res = await getProduct(pub(url), params({ slug: "masoor-dal" }));
    const text = await res.clone().text();
    const { product } = await body(res);
    expect(product.available).toBe(true);
    expect(product.variants.find((v: { id: string }) => v.id === variantIds[1]).available).toBe(true);
    expect(product.variants.find((v: { id: string }) => v.id === variantIds[0]).available).toBe(false);
    expect(product.images).toHaveLength(1);
    expect(text).not.toMatch(/cost|G1 Grocer|stockQty|6000/);

    // other zone: not available; fully reserved stock or a paused store: not available
    const other = await body(await getProduct(pub("/x?zone=BANANI"), params({ slug: "masoor-dal" })));
    expect(other.product.available).toBe(false);
    expect(banani).toBeTruthy();
    await db.update(storeOffers).set({ reservedQty: 3 }).where(eq(storeOffers.id, offer.id));
    expect((await body(await getProduct(pub(url), params({ slug: "masoor-dal" })))).product.available).toBe(
      false,
    );
    await db.update(storeOffers).set({ reservedQty: 0 }).where(eq(storeOffers.id, offer.id));
    await db.update(stores).set({ status: "paused" }).where(eq(stores.id, store.id));
    expect((await body(await getProduct(pub(url), params({ slug: "masoor-dal" })))).product.available).toBe(
      false,
    );

    expect((await getProduct(pub("/x?zone=MARS"), params({ slug: "masoor-dal" }))).status).toBe(404);
  });

  it("hides inactive products and categories", async () => {
    await patchProduct(
      send("PATCH", `/api/v1/admin/catalog/products/${productId}`, admin, { isActive: false }),
      params({ id: productId }),
    );
    expect((await getProduct(pub("/x"), params({ slug: "masoor-dal" }))).status).toBe(404);
    await patchProduct(
      send("PATCH", `/api/v1/admin/catalog/products/${productId}`, admin, { isActive: true }),
      params({ id: productId }),
    );
    await patchCategory(
      send("PATCH", `/api/v1/admin/catalog/categories/${categoryId}`, admin, { isActive: false }),
      params({ id: categoryId }),
    );
    const list = await body(await getProducts(pub("/api/v1/catalog/products?q=lentil")));
    expect(list.total).toBe(0);
    expect((await getProducts(pub("/api/v1/catalog/products?category=lentils"))).status).toBe(404);
  });

  it("rejects unknown query parameters", async () => {
    expect((await getProducts(pub("/api/v1/catalog/products?sort=price"))).status).toBe(400);
  });
});
