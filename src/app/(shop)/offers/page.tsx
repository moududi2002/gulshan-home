import { Tag } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Container } from "@/components/shop/container";
import { CopyCode } from "@/components/shop/copy-code";
import { EmptyState } from "@/components/shop/empty-state";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { ProductGrid } from "@/components/shop/product-grid";
import { formatDateTime } from "@/lib/dhaka-time";
import { formatPaisa } from "@/lib/money";
import { getOffers } from "@/server/web/offers";
import { getShopContext } from "@/server/web/shop-context";

export const metadata: Metadata = {
  title: "Offers",
  description: "Current price drops and coupon codes at Gulshan Home.",
};

type Coupon = Awaited<ReturnType<typeof getOffers>>["coupons"][number];

function couponValue(c: Coupon) {
  if (c.type === "flat") return `${formatPaisa(c.amountPaisa ?? 0)} off`;
  if (c.type === "percent")
    return `${(c.percentBps ?? 0) / 100}% off${c.maxDiscountPaisa ? ` (up to ${formatPaisa(c.maxDiscountPaisa)})` : ""}`;
  return "Free delivery";
}

function couponTerms(c: Coupon) {
  return [
    c.minOrderPaisa ? `On orders of ${formatPaisa(c.minOrderPaisa)} or more` : null,
    c.firstOrderOnly ? "Your first order only" : null,
    c.zones.length ? `In ${c.zones.join(", ")}` : null,
    c.type === "free_delivery" ? "Does not cover the small-order fee" : null,
    `Ends ${formatDateTime(c.endsAt)}`,
  ].filter(Boolean) as string[];
}

async function OffersContent() {
  const { db, zoneCode } = await getShopContext();
  const { products, coupons } = await getOffers(db, zoneCode ?? undefined);
  return (
    <Container className="py-8 md:py-12">
      <h1 className="font-display text-h1 font-semibold">Offers</h1>
      <p className="mt-2 max-w-2xl text-body text-ink-600">
        Current price drops and codes. Prices shown are the ones you pay; coupons are checked again at
        checkout.
      </p>

      {coupons.length ? (
        <section aria-labelledby="codes" className="mt-8">
          <h2 id="codes" className="text-h2 font-semibold">
            Coupon codes
          </h2>
          <ul className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {coupons.map((c) => (
              <li key={c.id} className="flex flex-col rounded-lg border border-stone-200 bg-white p-5">
                <p className="text-h3 font-semibold text-ink-900">{couponValue(c)}</p>
                {c.description ? <p className="mt-1 text-body-sm text-ink-600">{c.description}</p> : null}
                <ul className="mt-3 space-y-1 text-caption text-ink-600">
                  {couponTerms(c).map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
                <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                  <span className="font-mono rounded-sm border border-dashed border-green-700 bg-green-50 px-3 py-1.5 text-body font-semibold tracking-wide text-green-800">
                    {c.code}
                  </span>
                  <CopyCode code={c.code} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="drops" className="mt-10">
        <h2 id="drops" className="text-h2 font-semibold">
          Price drops
        </h2>
        <div className="mt-4">
          {products.length ? (
            <ProductGrid products={products} wide />
          ) : (
            <EmptyState
              icon={<Tag className="size-8" aria-hidden="true" />}
              title="No price drops right now"
              body="When products are cheaper than usual, you will find them here."
              action={{ href: "/shop", label: "Browse all products" }}
            />
          )}
        </div>
      </section>
    </Container>
  );
}

export default function OffersPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OffersContent />
    </Suspense>
  );
}
