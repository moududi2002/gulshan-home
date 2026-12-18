"use client";

import { AddToCartButton } from "@/components/product/add-to-cart-button";
import { ProductCard } from "@/components/product/product-card";
import { cn } from "@/lib/utils";
import { useCart } from "./cart-context";
import { WishlistButton } from "./wishlist-button";
import { CardHeart } from "./wishlist-context";

/** What a card needs from the public catalog (no stock counts, availability is yes/no). */
export type GridProduct = {
  id?: string;
  slug: string;
  nameEn: string;
  image: { url: string; altEn: string } | null;
  variants: {
    id: string;
    label: string;
    pricePaisa: number;
    compareAtPaisa: number | null;
    maxPerOrder: number;
    available: boolean | null;
  }[];
};

/** The variant a card adds: the cheapest one that can be sold in the chosen area. */
export function cardVariant(p: GridProduct) {
  const sellable = p.variants.filter((v) => v.available !== false);
  const pool = sellable.length ? sellable : p.variants;
  return [...pool].sort((a, b) => a.pricePaisa - b.pricePaisa)[0];
}

function Tile({ product, removable }: { product: GridProduct; removable?: boolean }) {
  const { quantityOf, setQuantity } = useCart();
  const v = cardVariant(product);
  const available = v.available !== false;
  return (
    <ProductCard
      product={{
        href: `/p/${product.slug}`,
        name: product.nameEn,
        unitLabel: v.label,
        price: v.pricePaisa,
        compareAtPrice: v.compareAtPaisa ?? undefined,
        imageUrl: product.image?.url,
        stock: available ? v.maxPerOrder : 0,
      }}
      corner={
        product.id && !removable ? (
          <CardHeart productId={product.id} productName={product.nameEn} />
        ) : undefined
      }
      action={
        <>
          <AddToCartButton
            productName={`${product.nameEn} ${v.label}`}
            quantity={quantityOf(v.id)}
            max={available ? v.maxPerOrder : 0}
            onQuantityChange={(next) => void setQuantity(v.id, next)}
          />
          {removable && product.id ? (
            <WishlistButton
              variant="remove"
              productId={product.id}
              productName={product.nameEn}
              initialSaved
              signedIn
              returnTo="/account/wishlist"
            />
          ) : null}
        </>
      }
    />
  );
}

/** Grid of products: 2 columns on phones, 3 on tablets, 4 on desktop (5 on wide category pages). */
export function ProductGrid({
  products,
  wide = false,
  removable = false,
}: {
  products: GridProduct[];
  wide?: boolean;
  /** Wishlist page: each card also gets a "Remove" action. */
  removable?: boolean;
}) {
  return (
    <ul className={cn("grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4", wide && "xl:grid-cols-5")}>
      {products.map((p) => (
        <li key={p.slug}>
          <Tile product={p} removable={removable} />
        </li>
      ))}
    </ul>
  );
}

/** Horizontal shelf on phones (scroll-snap), grid from tablet up. */
export function ProductShelf({ products, className }: { products: GridProduct[]; className?: string }) {
  return (
    <ul
      className={cn(
        "-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-4 md:overflow-visible md:px-0",
        className,
      )}
    >
      {products.map((p) => (
        <li key={p.slug} className="w-40 shrink-0 snap-start md:w-auto">
          <Tile product={p} />
        </li>
      ))}
    </ul>
  );
}
