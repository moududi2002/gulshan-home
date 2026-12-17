import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import type { Metadata } from "next";
import Link from "next/link";
import { AreaNotice } from "@/components/shop/area-notice";
import { Container } from "@/components/shop/container";
import { EmptyState } from "@/components/shop/empty-state";
import { Pagination } from "@/components/shop/pagination";
import { ProductGrid } from "@/components/shop/product-grid";
import { getCategoryTree, listProducts } from "@/server/modules/catalog/catalog.query";
import { pageParam } from "@/server/web/page-params";
import { getShopContext } from "@/server/web/shop-context";

export const metadata: Metadata = { title: "Shop all" };

async function ShopAllPageContent({ searchParams }: PageProps<"/shop">) {
  const page = pageParam((await searchParams).page);
  const { db, zoneCode, cart } = await getShopContext();
  const [tree, result] = await Promise.all([
    getCategoryTree(db),
    listProducts(db, { zone: zoneCode ?? undefined, page, limit: 24 }),
  ]);
  return (
    <Container className="py-8">
      <h1 className="font-display text-h1 font-semibold">Shop all</h1>
      <div className="mt-3">
        <AreaNotice zoneName={cart.zone?.nameEn ?? null} />
      </div>
      <nav aria-label="Categories" className="-mx-4 mt-6 overflow-x-auto px-4 md:mx-0 md:px-0">
        <ul className="flex gap-2 pb-2 md:flex-wrap">
          {tree.map((c) => (
            <li key={c.slug} className="shrink-0">
              <Link
                href={`/c/${c.slug}`}
                className="flex min-h-11 items-center rounded-full border border-stone-200 bg-white px-4 text-body-sm font-medium hover:border-green-300"
              >
                {c.nameEn}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-6">
        {result.items.length ? (
          <>
            <ProductGrid products={result.items} wide />
            <Pagination
              page={page}
              total={result.total}
              limit={result.limit}
              href={(p) => `/shop?page=${p}`}
            />
          </>
        ) : (
          <EmptyState
            title="Our shelves are being stocked"
            body="Products will appear here as our team adds them. Please check back soon."
            action={{ href: "/", label: "Back to home" }}
          />
        )}
      </div>
    </Container>
  );
}

export default function ShopAllPage(props: PageProps<"/shop">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ShopAllPageContent {...props} />
    </Suspense>
  );
}
