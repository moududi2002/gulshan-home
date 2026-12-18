import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import type { Metadata } from "next";
import { CartView } from "@/components/shop/cart-view";
import { Container } from "@/components/shop/container";
import { getShopContext } from "@/server/web/shop-context";

export const metadata: Metadata = { title: "Your cart", robots: { index: false } };

async function CartPageContent() {
  const { userId } = await getShopContext();
  return (
    <Container className="py-8">
      <h1 className="mb-6 font-display text-h1 font-semibold">Your cart</h1>
      <CartView signedIn={!!userId} />
    </Container>
  );
}

export default function CartPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CartPageContent />
    </Suspense>
  );
}
