"use client";

import { SiteHeader } from "@/components/layout/site-header";
import { useCart } from "./cart-context";

/** Site header bound to the live cart (count and delivery area). */
export function ShopHeader({ announcement, searchQuery }: { announcement?: string; searchQuery?: string }) {
  const { cart, itemCount } = useCart();
  return (
    <SiteHeader
      announcement={announcement}
      deliveryArea={cart.zone?.nameEn}
      cartCount={itemCount}
      searchQuery={searchQuery}
    />
  );
}
