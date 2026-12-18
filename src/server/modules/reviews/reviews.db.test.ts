import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PATCH as moderatePatch } from "@/app/api/v1/admin/reviews/[id]/route";
import { GET as moderationGet } from "@/app/api/v1/admin/reviews/route";
import { PATCH as profilePatch } from "@/app/api/v1/me/profile/route";
import { PUT as reviewPut } from "@/app/api/v1/me/reviews/[productId]/route";
import { SESSION_COOKIE, type Surface } from "../../auth/policy";
import { createSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import {
  auditLogs,
  categories,
  orderItems,
  orders,
  products,
  productVariants,
  roles,
  serviceZones,
  sessions,
  userRoles,
  users,
  zonePricingRules,
} from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb, testPhone } from "../../db/test/helpers";
import { firstName, productReviews } from "./reviews.service";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";

async function user(role: string, surface: Surface, mfa = false, name: string | null = null) {
  const [u] = await db.insert(users).values({ phone: testPhone(), name }).returning();
  const [r] = await db.select().from(roles).where(eq(roles.key, role));
  await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  const s = await createSession(db, { userId: u.id, surface, ip: null, userAgent: null });
  if (mfa) await db.update(sessions).set({ mfaVerifiedAt: new Date() }).where(eq(sessions.id, s.sessionId));
  return { userId: u.id, cookie: `${SESSION_COOKIE}=${s.token}` };
}
const send = (method: string, cookie: string, body?: unknown, path = "/x") =>
  new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = async (res: Response) => (await res.json()) as Record<string, any>;
const pid = (productId: string) => ({ params: Promise.resolve({ productId }) });
const rid = (id: string) => ({ params: Promise.resolve({ id }) });

let zoneId: string;
let ruleId: string;
let productId: string;
let variantId: string;

async function orderWith(userId: string, status: "delivered" | "placed", line: "picked" | "removed") {
  const [o] = await db
    .insert(orders)
    .values({
      orderNo: `GH-R-${randomUUID().slice(0, 8)}`,
      userId,
      zoneId,
      status,
      deliveryType: "asap",
      paymentMethod: "cod",
      addressSnapshot: {},
      pricingSnapshot: {},
      subtotalPaisa: 10_000,
      grandTotalPaisa: 10_000,
      zonePricingRuleId: ruleId,
      idempotencyKey: randomUUID(),
    } as typeof orders.$inferInsert)
    .returning({ id: orders.id });
  await db.insert(orderItems).values({
    orderId: o.id,
    productId,
    variantId,
    nameSnapshot: "Tea",
    variantLabelSnapshot: "400 g",
    skuSnapshot: "RV-TEA",
    soldBy: "unit",
    unitPricePaisa: 10_000,
    quantity: 1,
    lineTotalPaisa: 10_000,
    fulfilmentStatus: line,
  });
}

beforeAll(async () => {
  await seedReferenceData(db);
  [{ id: zoneId }] = await db.select().from(serviceZones).where(eq(serviceZones.code, "BANANI"));
  [{ id: ruleId }] = await db.select().from(zonePricingRules).where(eq(zonePricingRules.zoneId, zoneId));
  const [cat] = await db.select().from(categories).where(eq(categories.slug, "snacks-beverages"));
  const [p] = await db
    .insert(products)
    .values({ categoryId: cat.id, slug: "review-tea", nameEn: "Tea", nameBn: "চা" })
    .returning();
  productId = p.id;
  const [v] = await db
    .insert(productVariants)
    .values({ productId, sku: "RV-TEA", label: "400 g", netQty: 400, unit: "g", pricePaisa: 10_000 })
    .returning();
  variantId = v.id;
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("reviews", () => {
  it("only customers who received the product can review; nothing shows until published", async () => {
    const stranger = await user("customer", "shop");
    expect((await reviewPut(send("PUT", stranger.cookie, { rating: 5 }), pid(productId))).status).toBe(403);
    const notYet = await user("customer", "shop");
    await orderWith(notYet.userId, "placed", "picked");
    await orderWith(notYet.userId, "delivered", "removed");
    expect((await reviewPut(send("PUT", notYet.cookie, { rating: 5 }), pid(productId))).status).toBe(403);

    const buyer = await user("customer", "shop", false, "Rahima Akter Khan");
    await orderWith(buyer.userId, "delivered", "picked");
    expect((await reviewPut(send("PUT", buyer.cookie, { rating: 6 }), pid(productId))).status).toBe(400);
    const res = await reviewPut(
      send("PUT", buyer.cookie, { rating: 4, title: "Good tea", body: "Fresh and strong." }),
      pid(productId),
    );
    expect(res.status).toBe(200);
    const { review } = await read(res);
    expect(review.status).toBe("pending");
    expect((await productReviews(db, productId)).count).toBe(0);

    const admin = await user("admin", "admin", true);
    const queue = await read(await moderationGet(send("GET", admin.cookie)));
    expect(queue.items.find((i: { id: string }) => i.id === review.id)).toMatchObject({
      author: "Rahima K.",
    });
    expect(
      (await moderatePatch(send("PATCH", admin.cookie, { status: "published" }), rid(review.id))).status,
    ).toBe(200);
    const shown = await productReviews(db, productId);
    expect(shown).toMatchObject({ count: 1, average: 4 });
    expect(shown.items[0]).toMatchObject({ author: "Rahima K.", title: "Good tea" });
    expect(JSON.stringify(shown)).not.toContain("+880");
    expect(await db.$count(auditLogs, eq(auditLogs.targetId, review.id))).toBe(1);

    // Editing sends it back for checking.
    await reviewPut(send("PUT", buyer.cookie, { rating: 2 }), pid(productId));
    expect((await productReviews(db, productId)).count).toBe(0);

    const support = await user("support", "support");
    expect((await moderationGet(send("GET", support.cookie))).status).toBe(401);
  });

  it("shows first name and initial only", () => {
    expect(firstName(null)).toBe("Customer");
    expect(firstName("  Rahim  ")).toBe("Rahim");
    expect(firstName("rahim uddin")).toBe("rahim U.");
  });
});

describe("profile", () => {
  it("changes the customer's name with validation", async () => {
    const c = await user("customer", "shop");
    expect((await profilePatch(send("PATCH", c.cookie, { name: "<script>" }))).status).toBe(400);
    const ok = await read(await profilePatch(send("PATCH", c.cookie, { name: "  নাসরিন   আক্তার " })));
    expect(ok.profile.name).toBe("নাসরিন আক্তার");
    expect((await read(await profilePatch(send("PATCH", c.cookie, { name: null })))).profile.name).toBeNull();
  });
});
