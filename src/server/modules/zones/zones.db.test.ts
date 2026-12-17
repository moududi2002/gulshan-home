import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DELETE as delAddress, PATCH as patchAddress } from "@/app/api/v1/me/addresses/[id]/route";
import { GET as listAddr, POST as postAddress } from "@/app/api/v1/me/addresses/route";
import { GET as slotsGet } from "@/app/api/v1/zones/[code]/slots/route";
import { GET as locateGet } from "@/app/api/v1/zones/locate/route";
import { GET as zonesGet } from "@/app/api/v1/zones/route";
import { SESSION_COOKIE, type Surface } from "../../auth/policy";
import { createSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import { deliverySlots, roles, serviceZones, userRoles, users } from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb, testPhone } from "../../db/test/helpers";
import { getSlots } from "./zones.service";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";
let ip = 0;

async function login(role: string, surface: Surface) {
  const [u] = await db.insert(users).values({ phone: testPhone() }).returning();
  const [r] = await db.select().from(roles).where(eq(roles.key, role));
  await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  const s = await createSession(db, { userId: u.id, surface, ip: null, userAgent: null });
  return `${SESSION_COOKIE}=${s.token}`;
}
const req = (method: string, path: string, cookie = "", body?: unknown) =>
  new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      cookie,
      "x-real-ip": `10.3.0.${++ip % 250}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const params = <P>(p: P) => ({ params: Promise.resolve(p) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = async (res: Response) => (await res.json()) as Record<string, any>;

const home = {
  zone: "GULSHAN_2",
  label: "Home",
  recipientName: "Rahim",
  recipientPhone: "01712-345678",
  road: "Road 79",
  house: "House 12",
  flat: "4B",
};

beforeAll(async () => {
  await seedReferenceData(db);
  // A rough square around Gulshan 2 (lng, lat) so map pins can be checked.
  await db
    .update(serviceZones)
    .set({ boundary: "((90.40,23.78),(90.43,23.78),(90.43,23.81),(90.40,23.81))" })
    .where(eq(serviceZones.code, "GULSHAN_2"));
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("zones", () => {
  it("lists active areas and finds the area of a map point", async () => {
    const { zones } = await read(await zonesGet(req("GET", "/api/v1/zones")));
    expect(zones.map((z: { code: string }) => z.code)).toEqual(["GULSHAN_1", "GULSHAN_2", "BANANI"]);
    const inside = await read(await locateGet(req("GET", "/api/v1/zones/locate?lat=23.795&lng=90.415")));
    expect(inside.zone.code).toBe("GULSHAN_2");
    const outside = await read(await locateGet(req("GET", "/api/v1/zones/locate?lat=23.70&lng=90.40")));
    expect(outside.zone).toBeNull();
    expect((await locateGet(req("GET", "/api/v1/zones/locate?lat=200&lng=90"))).status).toBe(400);
  });

  it("creates hourly slots from settings, hides past and cut-off slots, and is idempotent", async () => {
    const now = new Date("2030-01-10T03:10:00Z"); // 09:10 in Dhaka
    const first = await getSlots(db, "BANANI", now);
    // today 10:00–21:00 (09:00 slot is within the 45-minute cutoff) + two full days of 14
    expect(first).toHaveLength(12 + 14 + 14);
    expect(first[0].startsAt).toBe("2030-01-10T04:00:00.000Z");
    expect(first.every((s) => s.available)).toBe(true);

    const again = await getSlots(db, "BANANI", now);
    expect(again.map((s) => s.id)).toEqual(first.map((s) => s.id));

    await db
      .update(deliverySlots)
      .set({ booked: 12 })
      .where(and(eq(deliverySlots.id, first[0].id)));
    expect((await getSlots(db, "BANANI", now))[0].available).toBe(false);
    expect(JSON.stringify(first)).not.toMatch(/capacity|booked/);
  });

  it("serves slots over HTTP and 404s unknown areas", async () => {
    const res = await slotsGet(req("GET", "/x"), params({ code: "GULSHAN_1" }));
    expect(res.status).toBe(200);
    expect((await slotsGet(req("GET", "/x"), params({ code: "MARS" }))).status).toBe(404);
    expect((await slotsGet(req("GET", "/x"), params({ code: "bad code" }))).status).toBe(404);
  });
});

describe("customer addresses", () => {
  let me: string;
  let homeId: string;

  it("requires a signed-in customer", async () => {
    expect((await listAddr(req("GET", "/api/v1/me/addresses"))).status).toBe(401);
    const admin = await login("admin", "admin");
    expect((await postAddress(req("POST", "/api/v1/me/addresses", admin, home))).status).toBe(401);
    me = await login("customer", "shop");
  });

  it("saves the first address as default with a normalised phone", async () => {
    const res = await postAddress(
      req("POST", "/api/v1/me/addresses", me, { ...home, lat: 23.795, lng: 90.415 }),
    );
    expect(res.status).toBe(201);
    const { address } = await read(res);
    homeId = address.id;
    expect(address).toMatchObject({
      isDefault: true,
      recipientPhone: "+8801712345678",
      zoneCode: "GULSHAN_2",
    });
  });

  it("rejects bad phones and pins outside the chosen area", async () => {
    const badPhone = await postAddress(
      req("POST", "/api/v1/me/addresses", me, { ...home, recipientPhone: "12345" }),
    );
    expect(badPhone.status).toBe(400);
    const outside = await postAddress(
      req("POST", "/api/v1/me/addresses", me, { ...home, lat: 23.7, lng: 90.4 }),
    );
    expect(outside.status).toBe(400);
    expect((await read(outside)).error.message).toMatch(/outside Gulshan 2/);
    const halfPin = await postAddress(req("POST", "/api/v1/me/addresses", me, { ...home, lat: 23.79 }));
    expect(halfPin.status).toBe(400);
    // zones without a drawn boundary accept any pin
    const banani = await postAddress(
      req("POST", "/api/v1/me/addresses", me, {
        ...home,
        zone: "BANANI",
        label: "Office",
        lat: 23.79,
        lng: 90.4,
      }),
    );
    expect(banani.status).toBe(201);
    expect((await read(banani)).address.isDefault).toBe(false);
  });

  it("moves the default and keeps other customers out", async () => {
    const { addresses } = await read(await listAddr(req("GET", "/api/v1/me/addresses", me)));
    const office = addresses.find((a: { label: string }) => a.label === "Office");
    const res = await patchAddress(
      req("PATCH", `/api/v1/me/addresses/${office.id}`, me, { isDefault: true, flat: "7A" }),
      params({ id: office.id }),
    );
    expect((await read(res)).address).toMatchObject({ isDefault: true, flat: "7A", recipientName: "Rahim" });
    const list = (await read(await listAddr(req("GET", "/api/v1/me/addresses", me)))).addresses;
    expect(list.map((a: { isDefault: boolean }) => a.isDefault)).toEqual([true, false]);

    const someoneElse = await login("customer", "shop");
    const peek = await patchAddress(
      req("PATCH", `/api/v1/me/addresses/${homeId}`, someoneElse, { road: "x" }),
      params({ id: homeId }),
    );
    expect(peek.status).toBe(404);
    expect((await delAddress(req("DELETE", "/x", someoneElse), params({ id: homeId }))).status).toBe(404);
    expect((await read(await listAddr(req("GET", "/api/v1/me/addresses", someoneElse)))).addresses).toEqual(
      [],
    );
  });

  it("deletes softly and caps the address book", async () => {
    expect((await delAddress(req("DELETE", "/x", me), params({ id: homeId }))).status).toBe(200);
    expect((await read(await listAddr(req("GET", "/api/v1/me/addresses", me)))).addresses).toHaveLength(1);
    for (let i = 0; i < 19; i++) {
      const r = await postAddress(req("POST", "/api/v1/me/addresses", me, { ...home, label: `A${i}` }));
      expect(r.status).toBe(201);
    }
    const over = await postAddress(req("POST", "/api/v1/me/addresses", me, home));
    expect(over.status).toBe(400);
  });
});
