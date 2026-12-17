import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET } from "@/app/api/v1/admin/finance-config/route";
import { POST as postZonePricing } from "@/app/api/v1/admin/finance-config/zone-pricing/route";
import { POST as postRefundPolicy } from "@/app/api/v1/admin/finance-config/refund-policy/route";
import { POST as postRiderPay } from "@/app/api/v1/admin/finance-config/rider-pay/route";
import { SESSION_COOKIE, type Surface } from "../../auth/policy";
import { createSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import { roles, serviceZones, sessions, userRoles, users } from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb } from "../../db/test/helpers";
import { getZonePricingAt } from "./config.service";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";
let n = 0;
let zoneId: string;

async function login(role: string, surface: Surface, mfa = true) {
  const [u] = await db
    .insert(users)
    .values({ phone: `+8801511${String(++n).padStart(6, "0")}` })
    .returning();
  const [r] = await db.select().from(roles).where(eq(roles.key, role));
  await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  const s = await createSession(db, { userId: u.id, surface, ip: null, userAgent: null });
  if (mfa) await db.update(sessions).set({ mfaVerifiedAt: new Date() }).where(eq(sessions.id, s.sessionId));
  return `${SESSION_COOKIE}=${s.token}`;
}

const post = (path: string, cookie: string, body: unknown) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, cookie },
    body: JSON.stringify(body),
  });

const zoneBody = () => ({
  zoneId,
  deliveryFeePaisa: 6_500,
  freeDeliveryMinSubtotalPaisa: 150_000,
  smallOrderBelowSubtotalPaisa: 50_000,
  smallOrderFeePaisa: 3_000,
  minOrderSubtotalPaisa: 0,
  codMaxOrderTotalPaisa: 500_000,
  effectiveFrom: new Date(Date.now() + 3_600_000).toISOString(),
  reason: "API test",
});

beforeAll(async () => {
  await seedReferenceData(db);
  // A zone of its own: scheduled price changes must not reach the live zones other files use.
  const [z] = await db
    .insert(serviceZones)
    .values({ code: "API_PRICING_TEST", nameEn: "API pricing test", nameBn: "পরীক্ষা", isActive: false })
    .returning();
  zoneId = z.id;
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("financial configuration API", () => {
  it("lets a Super Admin schedule changes", async () => {
    const cookie = await login("super_admin", "admin");
    const res = await postZonePricing(post("/api/v1/admin/finance-config/zone-pricing", cookie, zoneBody()));
    expect(res.status).toBe(201);
    expect((await getZonePricingAt(db, zoneId, new Date(Date.now() + 3_700_000)))?.deliveryFeePaisa).toBe(
      6_500,
    );

    const rp = await postRefundPolicy(
      post("/api/v1/admin/finance-config/refund-policy", cookie, {
        approvalThresholdPaisa: 120_000,
        reason: "API test",
        effectiveFrom: new Date(Date.now() + 7_200_000).toISOString(),
      }),
    );
    expect(rp.status).toBe(201);
    const rider = await postRiderPay(
      post("/api/v1/admin/finance-config/rider-pay", cookie, {
        zoneId: null,
        basePerDeliveryPaisa: 3_000,
        distanceIncludedM: 2_000,
        distanceRatePerKmPaisa: 1_000,
        peakWindows: [{ days: ["fri"], start: "18:00", end: "21:00" }],
        peakBonusPaisa: 1_000,
        reason: "Distance allowance",
        effectiveFrom: new Date(Date.now() + 7_200_000).toISOString(),
      }),
    );
    expect(rider.status).toBe(201);

    const list = await GET(new Request(`${ORIGIN}/api/v1/admin/finance-config`, { headers: { cookie } }));
    const body = await list.json();
    expect(body.zonePricing.length).toBeGreaterThanOrEqual(4);
    expect(body.refundPolicies.length).toBe(2);
  });

  it("refuses admins, ops managers, customers and sessions without two-factor", async () => {
    const admin = await login("admin", "admin");
    expect((await postZonePricing(post("/x", admin, zoneBody()))).status).toBe(403);
    // Admin can read but not write.
    expect((await GET(new Request(`${ORIGIN}/x`, { headers: { cookie: admin } }))).status).toBe(200);

    const opsManagerOnAdmin = await login("ops_manager", "admin");
    expect((await postZonePricing(post("/x", opsManagerOnAdmin, zoneBody()))).status).toBe(403);

    const customer = await login("customer", "shop");
    expect((await postZonePricing(post("/x", customer, zoneBody()))).status).toBe(401);

    const noMfa = await login("super_admin", "admin", false);
    expect((await postZonePricing(post("/x", noMfa, zoneBody()))).status).toBe(401);

    expect((await postZonePricing(post("/x", "", zoneBody()))).status).toBe(401);
  });

  it("validates input strictly", async () => {
    const cookie = await login("super_admin", "admin");
    const bad = [
      { ...zoneBody(), deliveryFeePaisa: 60.5 },
      { ...zoneBody(), deliveryFeePaisa: -1 },
      { ...zoneBody(), reason: "" },
      { ...zoneBody(), extra: true },
      { ...zoneBody(), effectiveFrom: "tomorrow" },
    ];
    for (const b of bad) {
      expect((await postZonePricing(post("/x", cookie, b))).status).toBe(400);
    }
    const past = await postZonePricing(
      post("/x", cookie, { ...zoneBody(), effectiveFrom: "2020-01-01T00:00:00Z" }),
    );
    expect(past.status).toBe(400);
  });
});
