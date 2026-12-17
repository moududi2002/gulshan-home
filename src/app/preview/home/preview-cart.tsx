"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { SiteHeader } from "@/components/layout/site-header";
import { AddToCartButton } from "@/components/product/add-to-cart-button";
import { ProductCard, type ProductCardData } from "@/components/product/product-card";
import { cn } from "@/lib/utils";

/** In-memory cart for the design preview only. The real cart is server-backed (Phase 4). */
type PreviewCartState = {
  quantities: Record<string, number>;
  setQuantity: (key: string, quantity: number) => void;
};

const PreviewCartContext = createContext<PreviewCartState | null>(null);

function usePreviewCart() {
  const value = useContext(PreviewCartContext);
  if (!value) throw new Error("usePreviewCart must be used inside PreviewCartProvider");
  return value;
}

export function PreviewCartProvider({ children }: { children: ReactNode }) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const setQuantity = (key: string, quantity: number) =>
    setQuantities((current) => ({ ...current, [key]: quantity }));
  return (
    <PreviewCartContext.Provider value={{ quantities, setQuantity }}>{children}</PreviewCartContext.Provider>
  );
}

export function PreviewHeader(props: { announcement: string; deliveryArea?: string }) {
  const { quantities } = usePreviewCart();
  const count = Object.values(quantities).reduce((sum, q) => sum + q, 0);
  return <SiteHeader {...props} cartCount={count} />;
}

/** Horizontal shelf on mobile (scroll-snap), grid from tablet up. */
export function ProductShelf({ products, className }: { products: ProductCardData[]; className?: string }) {
  const { quantities, setQuantity } = usePreviewCart();
  return (
    <ul
      className={cn(
        "-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-4 md:overflow-visible md:px-0",
        className,
      )}
    >
      {products.map((product) => {
        const key = `${product.name} ${product.unitLabel}`;
        return (
          <li key={key} className="w-40 shrink-0 snap-start md:w-auto">
            <ProductCard
              product={product}
              action={
                <AddToCartButton
                  productName={key}
                  quantity={quantities[key] ?? 0}
                  max={Math.min(product.stock, 10)}
                  onQuantityChange={(next) => setQuantity(key, next)}
                />
              }
            />
          </li>
        );
      })}
    </ul>
  );
}
