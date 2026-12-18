import { and, asc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { Database } from "../../db/client";
import {
  brands,
  categories,
  productImages,
  products,
  productVariants,
  serviceZones,
  storeOffers,
  stores,
} from "../../db/schema";
import { AppError } from "../../http/errors";
import type { ProductListQuery } from "./catalog.schema";

/**
 * Public (customer) catalog reads. Only active, non-deleted rows are returned, and never
 * cost prices, store names or stock counts: availability is a yes/no per delivery zone.
 */

export type CategoryNode = {
  id: string;
  slug: string;
  nameEn: string;
  nameBn: string;
  imageUrl: string | null;
  children: CategoryNode[];
};

export type PublicVariant = {
  id: string;
  label: string;
  soldBy: "unit" | "weight";
  netQty: number;
  unit: string;
  pricePaisa: number;
  compareAtPaisa: number | null;
  maxPerOrder: number;
  /** In stock at an active store in the requested zone; null when no zone was given. */
  available: boolean | null;
};

export type PublicImage = { url: string; altEn: string; sourceCredit: string | null };

export type ProductSummary = {
  id: string;
  slug: string;
  nameEn: string;
  nameBn: string;
  brand: string | null;
  category: { slug: string; nameEn: string; nameBn: string };
  image: PublicImage | null;
  variants: PublicVariant[];
  fromPricePaisa: number;
  available: boolean | null;
};

export type ProductDetail = Omit<ProductSummary, "image"> & {
  descriptionEn: string | null;
  descriptionBn: string | null;
  images: PublicImage[];
};

/** Active category tree. A child under an inactive parent is hidden too. */
export async function getCategoryTree(db: Database): Promise<CategoryNode[]> {
  const rows = await db
    .select({
      id: categories.id,
      parentId: categories.parentId,
      slug: categories.slug,
      nameEn: categories.nameEn,
      nameBn: categories.nameBn,
      imageUrl: categories.imageUrl,
    })
    .from(categories)
    .where(and(eq(categories.isActive, true), isNull(categories.deletedAt)))
    .orderBy(asc(categories.depth), asc(categories.sortOrder), asc(categories.nameEn));

  const byId = new Map<string, CategoryNode>();
  const roots: CategoryNode[] = [];
  for (const r of rows) {
    const node: CategoryNode = {
      id: r.id,
      slug: r.slug,
      nameEn: r.nameEn,
      nameBn: r.nameBn,
      imageUrl: r.imageUrl,
      children: [],
    };
    if (r.parentId === null) {
      roots.push(node);
      byId.set(r.id, node);
    } else {
      const parent = byId.get(r.parentId); // parents come first (ordered by depth)
      if (parent) {
        parent.children.push(node);
        byId.set(r.id, node);
      }
    }
  }
  return roots;
}

/** Active zone id for a zone code, or 404. */
async function zoneIdFor(db: Database, code: string): Promise<string> {
  const [z] = await db
    .select({ id: serviceZones.id })
    .from(serviceZones)
    .where(and(eq(serviceZones.code, code), eq(serviceZones.isActive, true)));
  if (!z) throw new AppError("not_found", "We do not deliver to this area yet.");
  return z.id;
}

/** The active category with this slug and its active descendants, or 404. */
async function categoryScope(db: Database, slug: string): Promise<string[]> {
  const res = await db.execute<{ id: string }>(sql`
    with recursive tree as (
      select id from categories
      where slug = ${slug} and is_active and deleted_at is null
      union all
      select c.id from categories c join tree t on c.parent_id = t.id
      where c.is_active and c.deleted_at is null
    )
    select id from tree
  `);
  if (res.rows.length === 0) throw new AppError("not_found", "Category not found.");
  return res.rows.map((r) => r.id);
}

/** Escapes LIKE wildcards so user text is matched literally. */
export function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Variant ids (from `ids`) that have free stock at an active store in the zone. */
async function availableVariantIds(db: Database, zoneId: string, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db
    .selectDistinct({ variantId: storeOffers.variantId })
    .from(storeOffers)
    .innerJoin(stores, eq(stores.id, storeOffers.storeId))
    .where(
      and(
        inArray(storeOffers.variantId, ids),
        eq(storeOffers.isActive, true),
        eq(stores.status, "active"),
        eq(stores.zoneId, zoneId),
        sql`${storeOffers.stockQty} - ${storeOffers.reservedQty} > 0`,
      ),
    );
  return new Set(rows.map((r) => r.variantId));
}

async function variantsFor(
  db: Database,
  productIds: string[],
  zoneId: string | null,
): Promise<Map<string, PublicVariant[]>> {
  const out = new Map<string, PublicVariant[]>();
  if (productIds.length === 0) return out;
  const rows = await db
    .select({
      id: productVariants.id,
      productId: productVariants.productId,
      label: productVariants.label,
      soldBy: productVariants.soldBy,
      netQty: productVariants.netQty,
      unit: productVariants.unit,
      pricePaisa: productVariants.pricePaisa,
      compareAtPaisa: productVariants.compareAtPaisa,
      maxPerOrder: productVariants.maxPerOrder,
    })
    .from(productVariants)
    .where(
      and(
        inArray(productVariants.productId, productIds),
        eq(productVariants.isActive, true),
        isNull(productVariants.deletedAt),
      ),
    )
    .orderBy(asc(productVariants.sortOrder), asc(productVariants.pricePaisa));
  const stocked = zoneId
    ? await availableVariantIds(
        db,
        zoneId,
        rows.map((r) => r.id),
      )
    : null;
  for (const { productId, ...v } of rows) {
    const list = out.get(productId) ?? [];
    list.push({ ...v, available: stocked ? stocked.has(v.id) : null });
    out.set(productId, list);
  }
  return out;
}

const visibleProduct = (): SQL =>
  and(
    eq(products.isActive, true),
    isNull(products.deletedAt),
    eq(categories.isActive, true),
    isNull(categories.deletedAt),
    sql`exists (select 1 from product_variants v
      where v.product_id = ${products.id} and v.is_active and v.deleted_at is null)`,
  )!;

const productColumns = {
  id: products.id,
  slug: products.slug,
  nameEn: products.nameEn,
  nameBn: products.nameBn,
  brand: brands.name,
  categorySlug: categories.slug,
  categoryNameEn: categories.nameEn,
  categoryNameBn: categories.nameBn,
};

function summarize(
  p: {
    id: string;
    slug: string;
    nameEn: string;
    nameBn: string;
    brand: string | null;
    categorySlug: string;
    categoryNameEn: string;
    categoryNameBn: string;
  },
  variants: PublicVariant[],
) {
  return {
    id: p.id,
    slug: p.slug,
    nameEn: p.nameEn,
    nameBn: p.nameBn,
    brand: p.brand,
    category: { slug: p.categorySlug, nameEn: p.categoryNameEn, nameBn: p.categoryNameBn },
    variants,
    fromPricePaisa: Math.min(...variants.map((v) => v.pricePaisa)),
    available: variants[0]?.available === null ? null : variants.some((v) => v.available),
  };
}

type ProductRow = Parameters<typeof summarize>[0];

/** Rows → summaries with variants (and zone availability) and the first image. */
async function hydrate(db: Database, rows: ProductRow[], zoneId: string | null): Promise<ProductSummary[]> {
  const ids = rows.map((r) => r.id);
  const [variants, images] = await Promise.all([
    variantsFor(db, ids, zoneId),
    ids.length
      ? db
          .selectDistinctOn([productImages.productId], {
            productId: productImages.productId,
            url: productImages.url,
            altEn: productImages.altEn,
            sourceCredit: productImages.sourceCredit,
          })
          .from(productImages)
          .where(inArray(productImages.productId, ids))
          .orderBy(productImages.productId, asc(productImages.sortOrder), asc(productImages.id))
      : Promise.resolve([]),
  ]);
  const imageBy = new Map(images.map(({ productId, ...img }) => [productId, img]));

  return rows
    .filter((r) => variants.has(r.id))
    .map((r) => ({ ...summarize(r, variants.get(r.id)!), image: imageBy.get(r.id) ?? null }));
}

/** Visible products by id, in the order given (hidden or removed ones are left out). */
export async function productsByIds(
  db: Database,
  ids: string[],
  zoneCode?: string,
): Promise<ProductSummary[]> {
  if (ids.length === 0) return [];
  const zoneId = zoneCode ? await zoneIdFor(db, zoneCode) : null;
  const rows = await db
    .select(productColumns)
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(brands, eq(brands.id, products.brandId))
    .where(and(inArray(products.id, ids), visibleProduct()));
  const order = new Map(ids.map((id, i) => [id, i]));
  rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  return hydrate(db, rows, zoneId);
}

export type ProductPage = { items: ProductSummary[]; page: number; limit: number; total: number };

/** Paged product list, filtered by category (incl. sub-categories) and/or search text. */
export async function listProducts(db: Database, q: ProductListQuery): Promise<ProductPage> {
  const zoneId = q.zone ? await zoneIdFor(db, q.zone) : null;
  const where: SQL[] = [visibleProduct()];
  if (q.category) where.push(inArray(products.categoryId, await categoryScope(db, q.category)));

  let rank: SQL | null = null;
  if (q.q) {
    const pattern = likePattern(q.q);
    where.push(sql`(
      ${products.nameEn} ilike ${pattern} or ${products.nameBn} ilike ${pattern}
      or exists (select 1 from unnest(${products.searchTerms}) t where t ilike ${pattern})
      or word_similarity(${q.q}, ${products.nameEn}) > 0.4
    )`);
    rank = sql`greatest(word_similarity(${q.q}, ${products.nameEn}), word_similarity(${q.q}, ${products.nameBn}))`;
  }

  const filter = and(...where);
  const base = db
    .select(productColumns)
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(brands, eq(brands.id, products.brandId))
    .where(filter);
  const ordered = rank
    ? base.orderBy(sql`${rank} desc`, asc(products.nameEn), asc(products.id))
    : base.orderBy(asc(products.nameEn), asc(products.id));
  const [rows, [{ total }]] = await Promise.all([
    ordered.limit(q.limit).offset((q.page - 1) * q.limit),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(filter),
  ]);

  const items = await hydrate(db, rows, zoneId);
  return { items, page: q.page, limit: q.limit, total };
}

/** One visible product by slug with all images and variants, or 404. */
export async function getProductBySlug(
  db: Database,
  slug: string,
  zoneCode?: string,
): Promise<ProductDetail> {
  const zoneId = zoneCode ? await zoneIdFor(db, zoneCode) : null;
  const [p] = await db
    .select({
      ...productColumns,
      descriptionEn: products.descriptionEn,
      descriptionBn: products.descriptionBn,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(brands, eq(brands.id, products.brandId))
    .where(and(eq(products.slug, slug), visibleProduct()));
  if (!p) throw new AppError("not_found", "Product not found.");

  const [variants, images] = await Promise.all([
    variantsFor(db, [p.id], zoneId),
    db
      .select({
        url: productImages.url,
        altEn: productImages.altEn,
        sourceCredit: productImages.sourceCredit,
      })
      .from(productImages)
      .where(eq(productImages.productId, p.id))
      .orderBy(asc(productImages.sortOrder), asc(productImages.id)),
  ]);
  const list = variants.get(p.id);
  if (!list) throw new AppError("not_found", "Product not found.");
  return {
    ...summarize(p, list),
    descriptionEn: p.descriptionEn,
    descriptionBn: p.descriptionBn,
    images,
  };
}
