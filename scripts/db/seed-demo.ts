/**
 * DEVELOPMENT ONLY: fills a local database with a small demo catalogue (illustrative
 * products, prices and two demo stores per area) so the storefront can be clicked through.
 * Never run against production: it refuses unless NODE_ENV is not "production" and
 * ALLOW_DEMO_SEED=true. Every row it creates has a slug starting with "demo-".
 * Also creates demo staff accounts (phone numbers +880170000000X, see DEMO_STAFF) so the
 * staff panels can be tried with the development OTP log.
 * Usage: ALLOW_DEMO_SEED=true pnpm db:seed:demo
 */
import { existsSync } from "node:fs";
import { eq, inArray } from "drizzle-orm";
import { closeDb, getDb } from "../../src/server/db/client";
import {
  categories,
  deliveryPersonnel,
  products,
  productVariants,
  roles,
  serviceZones,
  staffZones,
  storeOffers,
  storeStaff,
  stores,
  userRoles,
  users,
} from "../../src/server/db/schema";
import { seedReferenceData } from "../../src/server/db/seed/seed";

/** Demo staff: one per panel. Admin and ops manager set up an authenticator app on first sign-in. */
const DEMO_STAFF = [
  { phone: "+8801700000001", name: "Demo Ops Agent", role: "ops_agent" },
  { phone: "+8801700000002", name: "Demo Store Staff", role: "store_staff" },
  { phone: "+8801700000003", name: "Demo Rider", role: "rider" },
  { phone: "+8801700000004", name: "Demo Admin", role: "admin" },
  { phone: "+8801700000005", name: "Demo Ops Manager", role: "ops_manager" },
  { phone: "+8801700000006", name: "Demo Support", role: "support" },
] as const;

type Item = [
  slug: string,
  en: string,
  bn: string,
  label: string,
  pricePaisa: number,
  unit: "kg" | "g" | "l" | "ml" | "pc" | "pack",
  netQty: number,
  weight?: boolean,
  terms?: string[],
];

const CATALOGUE: Record<string, Item[]> = {
  "fruits-vegetables": [
    ["potato", "Potato (Diamond)", "আলু", "1 kg", 6_000, "kg", 1, true, ["aloo", "alu"]],
    ["onion", "Local onion", "দেশি পেঁয়াজ", "1 kg", 9_000, "kg", 1, true, ["peyaj", "piyaj"]],
    ["tomato", "Tomato", "টমেটো", "500 g", 5_000, "g", 500, true],
    ["green-chilli", "Green chilli", "কাঁচা মরিচ", "250 g", 4_000, "g", 250, true, ["morich"]],
    ["banana-sagor", "Sagor banana", "সাগর কলা", "12 pcs", 12_000, "pc", 12],
    ["lemon", "Lemon (kagzi)", "কাগজি লেবু", "4 pcs", 4_000, "pc", 4],
  ],
  "meat-fish": [
    ["rui-fish", "Rui fish, cleaned", "রুই মাছ", "1 kg", 38_000, "kg", 1, true, ["rui"]],
    ["chicken-broiler", "Broiler chicken, skinless", "ব্রয়লার মুরগি", "1 kg", 26_000, "kg", 1, true, ["murgi"]],
    ["beef-bone-in", "Beef, bone-in", "গরুর মাংস", "1 kg", 78_000, "kg", 1, true, ["gorur mangsho"]],
  ],
  "dairy-eggs": [
    ["eggs-brown", "Farm eggs (brown)", "লাল ডিম", "12 pcs", 16_500, "pc", 12, false, ["dim"]],
    ["milk-pasteurised", "Pasteurised milk", "পাস্তুরিত দুধ", "1 l", 9_500, "l", 1, false, ["dudh"]],
  ],
  "rice-lentils-essentials": [
    ["miniket-rice", "Miniket rice", "মিনিকেট চাল", "5 kg", 42_500, "kg", 5, false, ["chal", "rice"]],
    ["masoor-dal", "Masoor dal (red lentils)", "মসুর ডাল", "1 kg", 13_500, "kg", 1, false, ["dal", "lentil"]],
    ["soybean-oil", "Soybean oil", "সয়াবিন তেল", "2 l", 37_000, "l", 2, false, ["tel", "oil"]],
    ["salt", "Iodised salt", "আয়োডিনযুক্ত লবণ", "1 kg", 4_200, "kg", 1, false, ["lobon"]],
    ["sugar", "White sugar", "চিনি", "1 kg", 13_000, "kg", 1, false, ["chini"]],
  ],
  "household-cleaning": [
    ["dish-liquid", "Dishwashing liquid", "থালা-বাসন ধোয়ার তরল", "500 ml", 18_000, "ml", 500],
    ["floor-cleaner", "Floor cleaner", "মেঝে পরিষ্কারক", "1 l", 26_000, "l", 1],
    ["laundry-powder", "Laundry powder", "কাপড় ধোয়ার পাউডার", "1 kg", 21_000, "kg", 1],
  ],
};

async function main() {
  if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
  if (process.env.NODE_ENV === "production" || process.env.ALLOW_DEMO_SEED !== "true") {
    throw new Error("Refusing: demo data is for local development only (set ALLOW_DEMO_SEED=true).");
  }
  const db = getDb();
  try {
    await seedReferenceData(db);
    const zones = await db.select().from(serviceZones);
    for (const z of zones) {
      for (const n of [1, 2]) {
        await db
          .insert(stores)
          .values({
            zoneId: z.id,
            slug: `demo-${z.code.toLowerCase().replace(/_/g, "-")}-store-${n}`,
            name: `Demo store ${n} (${z.nameEn})`,
            addressText: `Demo address, ${z.nameEn}`,
            status: "active",
          })
          .onConflictDoNothing();
      }
    }
    const demoStores = await db
      .select()
      .from(stores)
      .where(
        inArray(
          stores.zoneId,
          zones.map((z) => z.id),
        ),
      );
    let added = 0;
    for (const [catSlug, items] of Object.entries(CATALOGUE)) {
      const [cat] = await db.select().from(categories).where(eq(categories.slug, catSlug));
      if (!cat) continue;
      for (const [slug, en, bn, label, price, unit, netQty, weight, terms] of items) {
        const [p] = await db
          .insert(products)
          .values({
            categoryId: cat.id,
            slug: `demo-${slug}`,
            nameEn: en,
            nameBn: bn,
            searchTerms: terms ?? [],
          })
          .onConflictDoNothing()
          .returning();
        if (!p) continue;
        const [v] = await db
          .insert(productVariants)
          .values({
            productId: p.id,
            sku: `DEMO-${slug.toUpperCase()}`,
            label,
            netQty,
            unit,
            pricePaisa: price,
            soldBy: weight ? "weight" : "unit",
          })
          .returning();
        for (const s of demoStores.filter((x) => x.slug.startsWith("demo-")))
          await db.insert(storeOffers).values({
            storeId: s.id,
            variantId: v.id,
            costPricePaisa: Math.round(price * 0.85),
            stockQty: 50,
          });
        added++;
      }
    }
    console.log(`Demo catalogue ready (${added} new products).`);

    for (const st of DEMO_STAFF) {
      const [role] = await db.select().from(roles).where(eq(roles.key, st.role));
      await db.insert(users).values({ phone: st.phone, name: st.name }).onConflictDoNothing();
      const [u] = await db.select().from(users).where(eq(users.phone, st.phone));
      await db.insert(userRoles).values({ userId: u.id, roleId: role.id }).onConflictDoNothing();
      if (st.role === "ops_agent" || st.role === "ops_manager" || st.role === "rider")
        for (const z of zones)
          await db.insert(staffZones).values({ userId: u.id, zoneId: z.id }).onConflictDoNothing();
      if (st.role === "store_staff")
        for (const s of demoStores.filter((x) => x.slug.startsWith("demo-")))
          await db.insert(storeStaff).values({ storeId: s.id, userId: u.id }).onConflictDoNothing();
      if (st.role === "rider")
        await db
          .insert(deliveryPersonnel)
          .values({ userId: u.id, status: "available" })
          .onConflictDoNothing();
    }
    console.log(`Demo staff ready: ${DEMO_STAFF.map((s) => `${s.role} ${s.phone}`).join(", ")}.`);
  } finally {
    await closeDb();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
