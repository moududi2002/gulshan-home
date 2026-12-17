import { and, asc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Database, DbOrTx } from "../../db/client";
import {
  cartItems,
  carts,
  categories,
  productImages,
  products,
  productVariants,
  serviceZones,
  storeOffers,
  stores,
} from "../../db/schema";
import { randomToken, sha256 } from "../../auth/crypto";
import { AppError } from "../../http/errors";
import { getZonePricingAt } from "../finance/config.service";
import { computeOrderPricing, type OrderPricingResult } from "../finance/pricing";
import { getSetting } from "../settings/settings.service";
import type { CartItemInput } from "./cart.schema";

/**
 * Server-side cart. The client sends only variant ids and quantities; every read
 * recomputes prices, availability and fees from the database and reports problems as
 * per-line `issues` instead of silently changing the cart.
 */

/** Who the cart belongs to: a signed-in customer, or a guest holding a cart cookie. */
export type CartOwner = { userId: string } | { guestToken: string };

export type LineIssue =
  /** Product or variant was removed or hidden. The line is excluded from totals. */
  | "unavailable"
  /** No active store in the cart's zone has free stock right now. */
  | "out_of_stock"
  /** Quantity is above the variant's per-order limit (the limit may have been lowered). */
  | "over_limit";

export type CartLine = {
  variantId: string;
  productSlug: string;
  productNameEn: string;
  productNameBn: string;
  variantLabel: string;
  soldBy: "unit" | "weight";
  image: { url: string; altEn: string } | null;
  quantity: number;
  maxPerOrder: number;
  unitPricePaisa: number;
  compareAtPaisa: number | null;
  lineTotalPaisa: number;
  substitutionPreference: "best_match" | "specific_item" | "no_substitute" | "call_me";
  substituteVariantId: string | null;
  issues: LineIssue[];
};

export type CartView = {
  id: string | null;
  zone: { code: string; nameEn: string; nameBn: string } | null;
  lines: CartLine[];
  itemCount: number;
  /** Sum of lines without the `unavailable` issue, at today's prices. */
  itemsSubtotalPaisa: number;
  /**
   * Fee estimate for cash on delivery with today's zone pricing. Null until a zone is chosen.
   * The real numbers are fixed at checkout and stored on the order.
   */
  estimate:
    | (Omit<OrderPricingResult, "blockers"> & {
        blockers: OrderPricingResult["blockers"];
        codAvailable: boolean;
      })
    | null;
  /** True when every line can be ordered and nothing blocks checkout. */
  canCheckout: boolean;
};

const EMPTY: CartView = {
  id: null,
  zone: null,
  lines: [],
  itemCount: 0,
  itemsSubtotalPaisa: 0,
  estimate: null,
  canCheckout: false,
};

function ownerWhere(owner: CartOwner, now: Date) {
  return "userId" in owner
    ? eq(carts.userId, owner.userId)
    : and(
        eq(carts.guestTokenHash, sha256(owner.guestToken)),
        isNull(carts.userId),
        sql`(${carts.expiresAt} is null or ${carts.expiresAt} > ${now.toISOString()})`,
      );
}

async function findCart(db: DbOrTx, owner: CartOwner, now: Date, lock = false) {
  const q = db.select().from(carts).where(ownerWhere(owner, now));
  const [row] = lock ? await q.for("update") : await q;
  return row ?? null;
}

async function guestExpiry(db: DbOrTx, now: Date) {
  const { guestCartDays } = await getSetting(db, "cart");
  return new Date(now.getTime() + guestCartDays * 86_400_000);
}

/**
 * The owner's cart, created if missing. For a guest without a valid cookie a new token is
 * issued; the caller must set it as the cart cookie.
 */
async function ensureCart(
  db: DbOrTx,
  owner: CartOwner | null,
  now: Date,
): Promise<{ cart: typeof carts.$inferSelect; newGuestToken: string | null }> {
  if (owner) {
    const found = await findCart(db, owner, now, true);
    if (found) {
      if ("guestToken" in owner) {
        await db
          .update(carts)
          .set({ expiresAt: await guestExpiry(db, now) })
          .where(eq(carts.id, found.id));
      }
      return { cart: found, newGuestToken: null };
    }
  }
  if (owner && "userId" in owner) {
    // Concurrent first writes: the unique index on user_id decides, then re-read.
    await db.insert(carts).values({ userId: owner.userId }).onConflictDoNothing();
    return { cart: (await findCart(db, owner, now, true))!, newGuestToken: null };
  }
  const token = randomToken();
  const [cart] = await db
    .insert(carts)
    .values({ guestTokenHash: sha256(token), expiresAt: await guestExpiry(db, now) })
    .returning();
  return { cart, newGuestToken: token };
}

/** The variant must exist, be active, and belong to an active product in an active category. */
async function sellableVariant(db: DbOrTx, variantId: string) {
  const [v] = await db
    .select({ id: productVariants.id, maxPerOrder: productVariants.maxPerOrder })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(
      and(
        eq(productVariants.id, variantId),
        eq(productVariants.isActive, true),
        isNull(productVariants.deletedAt),
        eq(products.isActive, true),
        isNull(products.deletedAt),
        eq(categories.isActive, true),
        isNull(categories.deletedAt),
      ),
    );
  return v ?? null;
}

/** Sets one line: quantity 0 removes it. Returns a new guest token when a guest cart was created. */
export async function setCartItem(
  db: Database,
  owner: CartOwner | null,
  input: CartItemInput,
  now = new Date(),
): Promise<{ newGuestToken: string | null }> {
  return db.transaction(async (tx) => {
    if (input.quantity === 0) {
      if (!owner) return { newGuestToken: null };
      const cart = await findCart(tx, owner, now, true);
      if (cart) {
        await tx
          .delete(cartItems)
          .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.variantId, input.variantId)));
      }
      return { newGuestToken: null };
    }

    const variant = await sellableVariant(tx, input.variantId);
    if (!variant) throw new AppError("not_found", "This product is no longer available.");
    if (input.quantity > variant.maxPerOrder) {
      throw new AppError("bad_request", `You can order at most ${variant.maxPerOrder} of this item.`);
    }
    const preference = input.substitutionPreference ?? "best_match";
    let substituteVariantId: string | null = null;
    if (preference === "specific_item") {
      if (!input.substituteVariantId || input.substituteVariantId === input.variantId) {
        throw new AppError("bad_request", "Choose a different product as the substitute.");
      }
      if (!(await sellableVariant(tx, input.substituteVariantId))) {
        throw new AppError("bad_request", "The chosen substitute is not available.");
      }
      substituteVariantId = input.substituteVariantId;
    }

    const { cart, newGuestToken } = await ensureCart(tx, owner, now);
    const { maxLines } = await getSetting(tx, "cart");
    const [{ lines, hasLine }] = await tx
      .select({
        lines: sql<number>`count(*)::int`,
        hasLine: sql<boolean>`bool_or(${cartItems.variantId} = ${input.variantId})`,
      })
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id));
    if (!hasLine && lines >= maxLines) {
      throw new AppError("bad_request", `A cart can hold at most ${maxLines} different items.`);
    }

    await tx
      .insert(cartItems)
      .values({
        cartId: cart.id,
        variantId: input.variantId,
        quantity: input.quantity,
        substitutionPreference: preference,
        substituteVariantId,
      })
      .onConflictDoUpdate({
        target: [cartItems.cartId, cartItems.variantId],
        set: {
          quantity: input.quantity,
          substitutionPreference: preference,
          substituteVariantId,
          updatedAt: now,
        },
      });
    await tx.update(carts).set({ updatedAt: now }).where(eq(carts.id, cart.id));
    return { newGuestToken };
  });
}

/** Chooses the delivery zone used for availability and fees. */
export async function setCartZone(
  db: Database,
  owner: CartOwner | null,
  zoneCode: string,
  now = new Date(),
): Promise<{ newGuestToken: string | null }> {
  return db.transaction(async (tx) => {
    const [zone] = await tx
      .select({ id: serviceZones.id })
      .from(serviceZones)
      .where(and(eq(serviceZones.code, zoneCode), eq(serviceZones.isActive, true)));
    if (!zone) throw new AppError("not_found", "We do not deliver to this area yet.");
    const { cart, newGuestToken } = await ensureCart(tx, owner, now);
    await tx.update(carts).set({ zoneId: zone.id }).where(eq(carts.id, cart.id));
    return { newGuestToken };
  });
}

export async function clearCart(db: Database, owner: CartOwner | null, now = new Date()) {
  if (!owner) return;
  const cart = await findCart(db, owner, now);
  if (cart) await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
}

/**
 * Moves a guest cart into the customer's cart after sign-in: quantities are added and
 * capped at each item's limit, lines beyond the cart limit are dropped, and the guest
 * cart is deleted. Safe to call when there is no guest cart.
 */
export async function mergeGuestCart(
  db: Database,
  userId: string,
  guestToken: string | null,
  now = new Date(),
) {
  if (!guestToken) return;
  await db.transaction(async (tx) => {
    const guest = await findCart(tx, { guestToken }, now, true);
    if (!guest) return;
    const items = await tx
      .select()
      .from(cartItems)
      .where(eq(cartItems.cartId, guest.id))
      .orderBy(asc(cartItems.createdAt));
    const { cart } = await ensureCart(tx, { userId }, now);
    if (!cart.zoneId && guest.zoneId)
      await tx.update(carts).set({ zoneId: guest.zoneId }).where(eq(carts.id, cart.id));

    const { maxLines } = await getSetting(tx, "cart");
    const existing = await tx.select().from(cartItems).where(eq(cartItems.cartId, cart.id));
    const byVariant = new Map(existing.map((i) => [i.variantId, i]));
    let lineCount = existing.length;
    const limits = items.length
      ? new Map(
          (
            await tx
              .select({ id: productVariants.id, max: productVariants.maxPerOrder })
              .from(productVariants)
              .where(
                inArray(
                  productVariants.id,
                  items.map((i) => i.variantId),
                ),
              )
          ).map((v) => [v.id, v.max]),
        )
      : new Map<string, number>();

    for (const item of items) {
      const max = limits.get(item.variantId) ?? item.quantity;
      const mine = byVariant.get(item.variantId);
      if (mine) {
        await tx
          .update(cartItems)
          .set({ quantity: Math.min(mine.quantity + item.quantity, max, 999), updatedAt: now })
          .where(eq(cartItems.id, mine.id));
      } else if (lineCount < maxLines) {
        await tx.insert(cartItems).values({
          cartId: cart.id,
          variantId: item.variantId,
          quantity: Math.min(item.quantity, max),
          substitutionPreference: item.substitutionPreference,
          substituteVariantId: item.substituteVariantId,
        });
        lineCount += 1;
      }
    }
    await tx.delete(carts).where(eq(carts.id, guest.id));
  });
}

/** Reads and revalidates the cart. Never writes. */
export async function getCartView(
  db: Database,
  owner: CartOwner | null,
  now = new Date(),
): Promise<CartView> {
  if (!owner) return EMPTY;
  const cart = await findCart(db, owner, now);
  if (!cart) return EMPTY;

  const [zone] = cart.zoneId
    ? await db
        .select({
          id: serviceZones.id,
          code: serviceZones.code,
          nameEn: serviceZones.nameEn,
          nameBn: serviceZones.nameBn,
          isActive: serviceZones.isActive,
        })
        .from(serviceZones)
        .where(eq(serviceZones.id, cart.zoneId))
    : [];
  const activeZone = zone?.isActive ? zone : null;

  const rows = await db
    .select({
      variantId: cartItems.variantId,
      quantity: cartItems.quantity,
      substitutionPreference: cartItems.substitutionPreference,
      substituteVariantId: cartItems.substituteVariantId,
      productId: products.id,
      productSlug: products.slug,
      productNameEn: products.nameEn,
      productNameBn: products.nameBn,
      variantLabel: productVariants.label,
      soldBy: productVariants.soldBy,
      maxPerOrder: productVariants.maxPerOrder,
      unitPricePaisa: productVariants.pricePaisa,
      compareAtPaisa: productVariants.compareAtPaisa,
      sellable: sql<boolean>`(${productVariants.isActive} and ${productVariants.deletedAt} is null
        and ${products.isActive} and ${products.deletedAt} is null
        and ${categories.isActive} and ${categories.deletedAt} is null)`,
    })
    .from(cartItems)
    .innerJoin(productVariants, eq(productVariants.id, cartItems.variantId))
    .innerJoin(products, eq(products.id, productVariants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(eq(cartItems.cartId, cart.id))
    .orderBy(asc(cartItems.createdAt), asc(cartItems.id));

  const variantIds = rows.map((r) => r.variantId);
  const productIds = [...new Set(rows.map((r) => r.productId))];
  const [stocked, images] = await Promise.all([
    activeZone && variantIds.length
      ? db
          .selectDistinct({ variantId: storeOffers.variantId })
          .from(storeOffers)
          .innerJoin(stores, eq(stores.id, storeOffers.storeId))
          .where(
            and(
              inArray(storeOffers.variantId, variantIds),
              eq(storeOffers.isActive, true),
              eq(stores.status, "active"),
              eq(stores.zoneId, activeZone.id),
              sql`${storeOffers.stockQty} - ${storeOffers.reservedQty} > 0`,
            ),
          )
          .then((r) => new Set(r.map((x) => x.variantId)))
      : Promise.resolve(null),
    productIds.length
      ? db
          .selectDistinctOn([productImages.productId], {
            productId: productImages.productId,
            url: productImages.url,
            altEn: productImages.altEn,
          })
          .from(productImages)
          .where(inArray(productImages.productId, productIds))
          .orderBy(productImages.productId, asc(productImages.sortOrder), asc(productImages.id))
      : Promise.resolve([]),
  ]);
  const imageBy = new Map(images.map(({ productId, ...img }) => [productId, img]));

  const lines: CartLine[] = rows.map(({ productId, sellable, ...r }) => {
    const issues: LineIssue[] = [];
    if (!sellable) issues.push("unavailable");
    else {
      if (stocked && !stocked.has(r.variantId)) issues.push("out_of_stock");
      if (r.quantity > r.maxPerOrder) issues.push("over_limit");
    }
    return {
      ...r,
      image: imageBy.get(productId) ?? null,
      lineTotalPaisa: r.unitPricePaisa * r.quantity,
      issues,
    };
  });

  const counted = lines.filter((l) => !l.issues.includes("unavailable"));
  const itemsSubtotalPaisa = counted.reduce((s, l) => s + l.lineTotalPaisa, 0);
  const itemCount = counted.reduce((s, l) => s + l.quantity, 0);

  let estimate: CartView["estimate"] = null;
  if (activeZone && itemsSubtotalPaisa > 0) {
    const rule = await getZonePricingAt(db, activeZone.id, now);
    if (rule) {
      const { codRoundToTaka } = await getSetting(db, "payments");
      const result = computeOrderPricing(rule, {
        itemsSubtotalPaisa,
        discountPaisa: 0,
        paymentMethod: "cod",
        codRoundToTaka,
      });
      estimate = { ...result, codAvailable: !result.blockers.includes("cod_limit_exceeded") };
    }
  }

  return {
    id: cart.id,
    zone: activeZone ? { code: activeZone.code, nameEn: activeZone.nameEn, nameBn: activeZone.nameBn } : null,
    lines,
    itemCount,
    itemsSubtotalPaisa,
    estimate,
    canCheckout:
      lines.length > 0 &&
      lines.every((l) => l.issues.length === 0) &&
      estimate !== null &&
      !estimate.blockers.includes("below_min_order"),
  };
}

/** Deletes guest carts whose expiry has passed. For the maintenance worker. */
export async function pruneExpiredGuestCarts(db: Database, now = new Date()) {
  const res = await db
    .delete(carts)
    .where(and(isNull(carts.userId), lt(carts.expiresAt, now)))
    .returning({ id: carts.id });
  return res.length;
}
