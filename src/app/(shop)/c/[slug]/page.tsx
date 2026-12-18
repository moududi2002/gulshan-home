import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AreaNotice } from "@/components/shop/area-notice";
import { Container } from "@/components/shop/container";
import { EmptyState } from "@/components/shop/empty-state";
import { Pagination } from "@/components/shop/pagination";
import { ProductGrid } from "@/components/shop/product-grid";
import { getDb } from "@/server/db/client";
import { type CategoryNode, getCategoryTree, listProducts } from "@/server/modules/catalog/catalog.query";
import { pageParam } from "@/server/web/page-params";
import { getShopContext } from "@/server/web/shop-context";

function find(tree: CategoryNode[], slug: string, trail: CategoryNode[] = []): CategoryNode[] | null {
  for (const c of tree) {
    if (c.slug === slug) return [...trail, c];
    const hit = find(c.children, slug, [...trail, c]);
    if (hit) return hit;
  }
  return null;
}

export async function generateMetadata({ params }: PageProps<"/c/[slug]">): Promise<Metadata> {
  await connection(); // reads the live catalog, never at build time
  const trail = find(await getCategoryTree(getDb()), (await params).slug);
  return { title: trail?.at(-1)?.nameEn ?? "Category" };
}

async function CategoryPageContent({ params, searchParams }: PageProps<"/c/[slug]">) {
  const { slug } = await params;
  const page = pageParam((await searchParams).page);
  const { db, zoneCode, cart } = await getShopContext();
  const trail = find(await getCategoryTree(db), slug);
  if (!trail) notFound();
  const category = trail.at(-1)!;
  const result = await listProducts(db, { category: slug, zone: zoneCode ?? undefined, page, limit: 24 });

  return (
    <Container className="py-8">
      <nav aria-label="Breadcrumb" className="text-body-sm text-ink-600">
        <ol className="flex flex-wrap items-center gap-1">
          <li>
            <Link href="/shop" className="inline-flex min-h-11 items-center hover:text-green-700">
              Shop
            </Link>
          </li>
          {trail.map((c) => (
            <li key={c.slug} className="flex items-center gap-1">
              <span aria-hidden="true">/</span>
              {c.slug === slug ? (
                <span aria-current="page" className="text-ink-900">
                  {c.nameEn}
                </span>
              ) : (
                <Link
                  href={`/c/${c.slug}`}
                  className="inline-flex min-h-11 items-center hover:text-green-700"
                >
                  {c.nameEn}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <h1 className="mt-3 font-display text-h1 font-semibold">{category.nameEn}</h1>
      <p lang="bn" className="text-body text-ink-600">
        {category.nameBn}
      </p>
      {category.children.length ? (
        <ul className="mt-4 flex flex-wrap gap-2">
          {category.children.map((c) => (
            <li key={c.slug}>
              <Link
                href={`/c/${c.slug}`}
                className="flex min-h-11 items-center rounded-full border border-stone-200 bg-white px-4 text-body-sm font-medium hover:border-green-300"
              >
                {c.nameEn}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-4">
        <AreaNotice zoneName={cart.zone?.nameEn ?? null} />
      </div>
      <div className="mt-6">
        {result.items.length ? (
          <>
            <ProductGrid products={result.items} wide />
            <Pagination
              page={page}
              total={result.total}
              limit={result.limit}
              href={(p) => `/c/${slug}?page=${p}`}
            />
          </>
        ) : (
          <EmptyState
            title={`No ${category.nameEn.toLowerCase()} yet`}
            body="We are adding products to this aisle. Have a look at the rest of the shop meanwhile."
            action={{ href: "/shop", label: "Shop all products" }}
          />
        )}
      </div>
    </Container>
  );
}

export default function CategoryPage(props: PageProps<"/c/[slug]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CategoryPageContent {...props} />
    </Suspense>
  );
}
