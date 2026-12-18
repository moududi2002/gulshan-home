import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import type { Metadata } from "next";
import { AreaPicker } from "@/components/shop/area-picker";
import { Container } from "@/components/shop/container";
import { getShopContext } from "@/server/web/shop-context";
import { getSiteInfo } from "@/server/web/site-info";

export const metadata: Metadata = { title: "Delivery area" };

async function DeliveryAreaPageContent() {
  const { db } = await getShopContext();
  const site = await getSiteInfo(db);
  return (
    <Container className="max-w-3xl py-10">
      <h1 className="font-display text-h1 font-semibold">Where should we deliver?</h1>
      <p className="mt-2 text-body text-ink-600">
        Stock, prices and delivery slots depend on your area. We deliver every day, {site.hoursLabel}.
      </p>
      <div className="mt-8">
        <AreaPicker zones={site.zones} />
      </div>
      <p className="mt-6 text-body-sm text-ink-600">
        Not in one of these areas yet? We are starting with these neighbourhoods and will add more as we grow.
      </p>
    </Container>
  );
}

export default function DeliveryAreaPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DeliveryAreaPageContent />
    </Suspense>
  );
}
