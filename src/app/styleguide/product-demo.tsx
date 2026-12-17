"use client";

import { useState } from "react";
import { SiteHeader } from "@/components/layout/site-header";
import { AddToCartButton } from "@/components/product/add-to-cart-button";
import { ProductCard, type ProductCardData } from "@/components/product/product-card";

// Sample items for the styleguide only. Prices are illustrative, not a price list.
const SAMPLE_PRODUCTS: ProductCardData[] = [
  { href: "#", name: "Miniket Rice", unitLabel: "5 kg", price: 42500, stock: 40 },
  {
    href: "#",
    name: "Fresh Rui Fish (whole, cleaned)",
    unitLabel: "1 kg",
    price: 38000,
    compareAtPrice: 42000,
    stock: 3,
  },
  { href: "#", name: "Farm Eggs (brown)", unitLabel: "12 pcs", price: 16500, stock: 25 },
  { href: "#", name: "Liquid Dishwash Refill, Lemon", unitLabel: "500 ml", price: 11000, stock: 0 },
];

/** Interactive demo: header cart count follows the cards' add-to-cart steppers. */
export function ProductDemo() {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const cartCount = Object.values(quantities).reduce((sum, q) => sum + q, 0);

  return (
    <div className="flex flex-col gap-8">
      <div className="overflow-hidden rounded-lg border border-stone-200">
        <SiteHeader
          announcement="Delivering to Gulshan 1, Gulshan 2 and Banani, 8 am to 10 pm"
          deliveryArea="Gulshan 2"
          cartCount={cartCount}
        />
        <div className="h-24 bg-cream" />
      </div>

      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
        {SAMPLE_PRODUCTS.map((product) => (
          <li key={product.name}>
            <ProductCard
              product={product}
              action={
                <AddToCartButton
                  productName={`${product.name} ${product.unitLabel}`}
                  quantity={quantities[product.name] ?? 0}
                  max={Math.min(product.stock, 10)}
                  onQuantityChange={(next) =>
                    setQuantities((current) => ({ ...current, [product.name]: next }))
                  }
                />
              }
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
