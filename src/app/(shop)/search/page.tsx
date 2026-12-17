import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import type { Metadata } from "next";
import { SearchX } from "lucide-react";
import { AreaNotice } from "@/components/shop/area-notice";
import { Container } from "@/components/shop/container";
import { EmptyState } from "@/components/shop/empty-state";
import { Pagination } from "@/components/shop/pagination";
import { ProductGrid } from "@/components/shop/product-grid";
import { listProducts } from "@/server/modules/catalog/catalog.query";
import { pageParam, param } from "@/server/web/page-params";
import { getShopContext } from "@/server/web/shop-context";

export const metadata: Metadata = { title: "Search", robots: { index: false } };

async function SearchPageContent({ searchParams }: PageProps<"/search">) {
  const sp = await searchParams;
  const q = param(sp.q)?.replace(/\s+/g, " ").slice(0, 60);
  const page = pageParam(sp.page);
  const { db, zoneCode, cart } = await getShopContext();
  const result =
    q && q.length >= 2 ? await listProducts(db, { q, zone: zoneCode ?? undefined, page, limit: 24 }) : null;

  return (
    <Container className="py-8">
      <h1 className="font-display text-h1 font-semibold">
        {q ? (
          <>
            Results for <span className="text-green-700">“{q}”</span>
          </>
        ) : (
          "Search"
        )}
      </h1>
      {result ? (
        <p className="mt-1 text-body-sm text-ink-600" aria-live="polite">
          {result.total === 1 ? "1 product" : `${result.total} products`}
        </p>
      ) : null}
      <div className="mt-3">
        <AreaNotice zoneName={cart.zone?.nameEn ?? null} />
      </div>
      <div className="mt-6">
        {!result ? (
          <EmptyState
            title="What are you looking for?"
            body="Type at least two letters in the search box, in English or Bangla, for example “rice” or “চাল”."
          />
        ) : result.items.length ? (
          <>
            <ProductGrid products={result.items} wide />
            <Pagination
              page={page}
              total={result.total}
              limit={result.limit}
              href={(p) => `/search?q=${encodeURIComponent(q!)}&page=${p}`}
            />
          </>
        ) : (
          <EmptyState
            icon={<SearchX className="size-8" aria-hidden="true" />}
            title="Nothing found"
            body="Try a shorter word or another spelling, or browse the categories."
            action={{ href: "/shop", label: "Browse all products" }}
          />
        )}
      </div>
    </Container>
  );
}

export default function SearchPage(props: PageProps<"/search">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SearchPageContent {...props} />
    </Suspense>
  );
}
