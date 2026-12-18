"use client";

import { useState } from "react";
import { AddToCartButton } from "@/components/product/add-to-cart-button";
import { PriceTag } from "@/components/ui/price-tag";
import { cn } from "@/lib/utils";
import { useCart } from "./cart-context";
import { cardVariant, type GridProduct } from "./product-grid";

/** Variant chips, price and the add-to-cart stepper on the product page. */
export function ProductBuyBox({ product, zoneChosen }: { product: GridProduct; zoneChosen: boolean }) {
  const { quantityOf, setQuantity } = useCart();
  const [selected, setSelected] = useState(cardVariant(product).id);
  const v = product.variants.find((x) => x.id === selected)!;
  const available = v.available !== false;

  return (
    <div className="flex flex-col gap-5">
      {product.variants.length > 1 ? (
        <fieldset>
          <legend className="text-body-sm font-medium text-ink-900">Size</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {product.variants.map((x) => {
              const off = x.available === false;
              return (
                <label
                  key={x.id}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2 rounded-sm border px-3 text-body-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-green-600",
                    x.id === selected
                      ? "border-green-700 bg-green-50 font-medium"
                      : "border-stone-200 bg-white",
                    off && "text-ink-600",
                  )}
                >
                  <input
                    type="radio"
                    name="variant"
                    value={x.id}
                    checked={x.id === selected}
                    onChange={() => setSelected(x.id)}
                    className="sr-only"
                  />
                  {x.label}
                  {off ? <span className="text-caption">(out of stock)</span> : null}
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : (
        <p className="text-body text-ink-600">{v.label}</p>
      )}
      <PriceTag price={v.pricePaisa} compareAt={v.compareAtPaisa ?? undefined} className="text-h2" />
      {!zoneChosen ? (
        <p className="text-body-sm text-ink-600">Choose your delivery area to check stock near you.</p>
      ) : !available ? (
        <p className="text-body-sm font-medium text-danger-600">Out of stock in your area right now.</p>
      ) : null}
      <div className="max-w-xs">
        <AddToCartButton
          productName={`${product.nameEn} ${v.label}`}
          quantity={quantityOf(v.id)}
          max={available ? v.maxPerOrder : 0}
          onQuantityChange={(next) => void setQuantity(v.id, next)}
        />
      </div>
      <p className="text-caption text-ink-600">Up to {v.maxPerOrder} per order.</p>
    </div>
  );
}
