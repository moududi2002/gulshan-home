import { Heart } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AccountCrumbs } from "@/components/shop/account-crumbs";
import { Container } from "@/components/shop/container";
import { EmptyState } from "@/components/shop/empty-state";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { ProductGrid } from "@/components/shop/product-grid";
import { wishlistProducts } from "@/server/modules/wishlist/wishlist.service";
import { getShopContext } from "@/server/web/shop-context";

export const metadata: Metadata = { title: "Wishlist", robots: { index: false } };

async function WishlistContent() {
  const { db, userId, zoneCode } = await getShopContext();
  if (!userId) redirect("/login?next=/account/wishlist");
  const items = await wishlistProducts(db, userId, zoneCode ?? undefined);
  return (
    <Container className="py-8">
      <AccountCrumbs trail={[{ label: "Wishlist" }]} />
      <h1 className="mt-1 font-display text-h1 font-semibold">Wishlist</h1>
      {items.length ? (
        <p className="mt-2 text-body text-ink-600">
          {items.length} saved {items.length === 1 ? "product" : "products"}. Prices and stock are for your
          chosen area.
        </p>
      ) : null}
      <div className="mt-6">
        {items.length === 0 ? (
          <EmptyState
            icon={<Heart className="size-8" aria-hidden="true" />}
            title="Nothing saved yet"
            body="Tap “Save to wishlist” on any product to keep it here for later."
            action={{ href: "/shop", label: "Browse products" }}
          />
        ) : (
          <ProductGrid products={items} removable />
        )}
      </div>
    </Container>
  );
}

export default function WishlistPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <WishlistContent />
    </Suspense>
  );
}
