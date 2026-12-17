import { and, asc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { writeAudit } from "../../audit/audit";
import { type Principal, requirePermission } from "../../auth/authorize";
import type { Database, DbOrTx } from "../../db/client";
import { categories, productImages, products, productVariants } from "../../db/schema";
import type { RequestMeta } from "../../http/context";
import { AppError } from "../../http/errors";
import { pgErrorOf } from "../../db/errors";
import type {
  AdminProductListQuery,
  CategoryCreateInput,
  CategoryUpdateInput,
  ImageCreateInput,
  ProductCreateInput,
  ProductUpdateInput,
  VariantCreateInput,
  VariantUpdateInput,
} from "./catalog.schema";
import { likePattern } from "./catalog.query";

/**
 * Admin catalog writes. Every change runs in one transaction with its audit record.
 * Selling prices need `price:write` on top of `catalog:write`, so the two can be split
 * between roles later without code changes. Past orders are unaffected by edits because
 * order lines store their own snapshot.
 */

export type Actor = { principal: Principal; meta: RequestMeta };

const PRICE_FIELDS = ["pricePaisa", "compareAtPaisa"] as const;

const CONSTRAINT_MESSAGES: Record<string, string> = {
  categories_slug_uq: "A category with this slug already exists.",
  products_slug_uq: "A product with this slug already exists.",
  product_variants_sku_uq: "A variant with this SKU already exists.",
  product_variants_barcode_uq: "A variant with this barcode already exists.",
  categories_depth: "Categories can be at most 3 levels deep.",
  product_variants_compare_at: "The compare-at price must be above the selling price.",
};

/** Turns expected database errors into safe 4xx answers. Anything else is rethrown. */
function mapDbError(err: unknown): never {
  const pg = pgErrorOf(err);
  if (pg) {
    const known = pg.constraint ? CONSTRAINT_MESSAGES[pg.constraint] : undefined;
    if (pg.code === "23505") throw new AppError("conflict", known ?? "This value is already in use.");
    if (pg.code === "23503") throw new AppError("bad_request", "A referenced item does not exist.");
    if (pg.code === "23514") {
      // Our own triggers raise check_violation with a safe message and no constraint name.
      throw new AppError("bad_request", known ?? (pg.constraint ? "Invalid value." : pg.message));
    }
  }
  throw err;
}

async function inTx<T>(db: Database, fn: (tx: DbOrTx) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(fn);
  } catch (err) {
    mapDbError(err);
  }
}

function audit(
  tx: DbOrTx,
  actor: Actor,
  e: { action: string; type: string; id: string; before?: object | null; after?: object | null },
) {
  return writeAudit(tx, {
    action: e.action,
    actorUserId: actor.principal.userId,
    actorRole: actor.principal.roles.join(","),
    targetType: e.type,
    targetId: e.id,
    before: (e.before as Record<string, unknown>) ?? null,
    after: (e.after as Record<string, unknown>) ?? null,
    ip: actor.meta.ip,
    userAgent: actor.meta.userAgent,
    requestId: actor.meta.requestId,
  });
}

/** Only the keys whose values changed, as before/after pairs for the audit log. */
function diff<T extends Record<string, unknown>>(before: T, patch: Partial<T>) {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    const old = before[k];
    if (JSON.stringify(old) !== JSON.stringify(v)) {
      b[k] = old;
      a[k] = v;
    }
  }
  return { before: b, after: a, changed: Object.keys(a).length > 0 };
}

// ---------- categories ----------

export async function createCategory(db: Database, actor: Actor, input: CategoryCreateInput) {
  requirePermission(actor.principal, "catalog:write");
  return inTx(db, async (tx) => {
    const [row] = await tx.insert(categories).values(input).returning();
    await audit(tx, actor, { action: "catalog.category.created", type: "category", id: row.id, after: row });
    return row;
  });
}

export async function updateCategory(db: Database, actor: Actor, id: string, patch: CategoryUpdateInput) {
  requirePermission(actor.principal, "catalog:write");
  return inTx(db, async (tx) => {
    const [current] = await tx
      .select()
      .from(categories)
      .where(and(eq(categories.id, id), isNull(categories.deletedAt)))
      .for("update");
    if (!current) throw new AppError("not_found", "Category not found.");
    const d = diff(current, patch);
    if (!d.changed) return current;
    const [row] = await tx.update(categories).set(patch).where(eq(categories.id, id)).returning();
    await audit(tx, actor, { action: "catalog.category.updated", type: "category", id, ...d });
    return row;
  });
}

// ---------- products ----------

export async function createProduct(db: Database, actor: Actor, input: ProductCreateInput) {
  requirePermission(actor.principal, "catalog:write");
  requirePermission(actor.principal, "price:write");
  const { variants, images, ...product } = input;
  return inTx(db, async (tx) => {
    const [row] = await tx.insert(products).values(product).returning();
    const vs = await tx
      .insert(productVariants)
      .values(variants.map((v) => ({ ...v, productId: row.id })))
      .returning();
    const imgs = images?.length
      ? await tx
          .insert(productImages)
          .values(images.map((img, i) => ({ sortOrder: i, ...img, productId: row.id })))
          .returning()
      : [];
    await audit(tx, actor, {
      action: "catalog.product.created",
      type: "product",
      id: row.id,
      after: { ...row, variants: vs, images: imgs },
    });
    return { ...row, variants: vs, images: imgs };
  });
}

export async function updateProduct(db: Database, actor: Actor, id: string, patch: ProductUpdateInput) {
  requirePermission(actor.principal, "catalog:write");
  return inTx(db, async (tx) => {
    const [current] = await tx
      .select()
      .from(products)
      .where(and(eq(products.id, id), isNull(products.deletedAt)))
      .for("update");
    if (!current) throw new AppError("not_found", "Product not found.");
    const d = diff(current, patch);
    if (!d.changed) return current;
    const [row] = await tx.update(products).set(patch).where(eq(products.id, id)).returning();
    await audit(tx, actor, { action: "catalog.product.updated", type: "product", id, ...d });
    return row;
  });
}

async function lockProduct(tx: DbOrTx, id: string) {
  const [p] = await tx
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.id, id), isNull(products.deletedAt)))
    .for("update");
  if (!p) throw new AppError("not_found", "Product not found.");
}

// ---------- variants ----------

export async function addVariant(db: Database, actor: Actor, productId: string, input: VariantCreateInput) {
  requirePermission(actor.principal, "catalog:write");
  requirePermission(actor.principal, "price:write");
  return inTx(db, async (tx) => {
    await lockProduct(tx, productId);
    const [row] = await tx
      .insert(productVariants)
      .values({ ...input, productId })
      .returning();
    await audit(tx, actor, {
      action: "catalog.variant.created",
      type: "product_variant",
      id: row.id,
      after: row,
    });
    return row;
  });
}

export async function updateVariant(db: Database, actor: Actor, id: string, patch: VariantUpdateInput) {
  requirePermission(actor.principal, "catalog:write");
  const touchesPrice = PRICE_FIELDS.some((k) => patch[k] !== undefined);
  if (touchesPrice) requirePermission(actor.principal, "price:write");
  return inTx(db, async (tx) => {
    const [current] = await tx
      .select()
      .from(productVariants)
      .where(and(eq(productVariants.id, id), isNull(productVariants.deletedAt)))
      .for("update");
    if (!current) throw new AppError("not_found", "Variant not found.");
    const d = diff(current, patch);
    if (!d.changed) return current;
    const [row] = await tx.update(productVariants).set(patch).where(eq(productVariants.id, id)).returning();
    const priceChanged = PRICE_FIELDS.some((k) => k in d.after);
    await audit(tx, actor, {
      action: priceChanged ? "catalog.variant.price_changed" : "catalog.variant.updated",
      type: "product_variant",
      id,
      ...d,
    });
    return row;
  });
}

// ---------- images ----------

export async function addImage(db: Database, actor: Actor, productId: string, input: ImageCreateInput) {
  requirePermission(actor.principal, "catalog:write");
  return inTx(db, async (tx) => {
    await lockProduct(tx, productId);
    const [row] = await tx
      .insert(productImages)
      .values({ ...input, productId })
      .returning();
    await audit(tx, actor, { action: "catalog.image.added", type: "product_image", id: row.id, after: row });
    return row;
  });
}

export async function removeImage(db: Database, actor: Actor, imageId: string) {
  requirePermission(actor.principal, "catalog:write");
  return inTx(db, async (tx) => {
    const [row] = await tx.delete(productImages).where(eq(productImages.id, imageId)).returning();
    if (!row) throw new AppError("not_found", "Image not found.");
    await audit(tx, actor, {
      action: "catalog.image.removed",
      type: "product_image",
      id: row.id,
      before: row,
    });
  });
}

// ---------- admin reads (incl. inactive) ----------

export async function adminListProducts(db: Database, principal: Principal, q: AdminProductListQuery) {
  requirePermission(principal, "catalog:read");
  const where: SQL[] = [isNull(products.deletedAt)];
  if (q.status !== "all") where.push(eq(products.isActive, q.status === "active"));
  if (q.category) {
    const [c] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.slug, q.category));
    if (!c) throw new AppError("not_found", "Category not found.");
    where.push(eq(products.categoryId, c.id));
  }
  if (q.q) {
    const pattern = likePattern(q.q);
    where.push(
      or(
        ilike(products.nameEn, pattern),
        ilike(products.nameBn, pattern),
        ilike(products.slug, pattern),
        sql`exists (select 1 from product_variants v where v.product_id = ${products.id}
          and (v.sku ilike ${pattern} or v.barcode = ${q.q}))`,
      )!,
    );
  }
  const filter = and(...where);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(products)
      .where(filter)
      .orderBy(asc(products.nameEn), asc(products.id))
      .limit(q.limit)
      .offset((q.page - 1) * q.limit),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(products)
      .where(filter),
  ]);
  const ids = rows.map((r) => r.id);
  const variants = ids.length
    ? await db
        .select()
        .from(productVariants)
        .where(and(inArray(productVariants.productId, ids), isNull(productVariants.deletedAt)))
        .orderBy(asc(productVariants.sortOrder))
    : [];
  const items = rows.map((p) => ({ ...p, variants: variants.filter((v) => v.productId === p.id) }));
  return { items, page: q.page, limit: q.limit, total };
}

/** Flat list of all non-deleted categories, including inactive ones. */
export async function adminListCategories(db: Database) {
  return db
    .select()
    .from(categories)
    .where(isNull(categories.deletedAt))
    .orderBy(asc(categories.depth), asc(categories.sortOrder), asc(categories.nameEn));
}
