import { Package } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { PriceTag } from "@/components/ui/price-tag";
import { discountPercent, type Paisa } from "@/lib/money";
import { cn } from "@/lib/utils";

/** Stock at or below this shows "Only N left". */
export const LOW_STOCK_THRESHOLD = 5;

export type ProductCardData = {
  href: string;
  name: string;
  /** Pack size shown under the name, e.g. "5 kg", "1 L", "12 pcs". */
  unitLabel: string;
  price: Paisa;
  compareAtPrice?: Paisa;
  imageUrl?: string;
  /** Units available to sell now. */
  stock: number;
};

export type ProductCardProps = {
  product: ProductCardData;
  /** The add-to-cart control, so the card stays a server component. */
  action?: ReactNode;
  /** Small control over the photo's top-right corner (the wishlist heart). */
  corner?: ReactNode;
  className?: string;
};

export function ProductCard({ product, action, corner, className }: ProductCardProps) {
  const outOfStock = product.stock <= 0;
  const lowStock = !outOfStock && product.stock <= LOW_STOCK_THRESHOLD;
  const off = product.compareAtPrice ? discountPercent(product.compareAtPrice, product.price) : 0;

  return (
    <article
      className={cn(
        "group relative flex h-full flex-col rounded-lg border border-stone-200 bg-white p-3",
        "transition-[border-color,box-shadow] duration-200 ease-enter hover:border-green-300 hover:shadow-card",
        "has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-green-600",
        className,
      )}
    >
      <div className="relative aspect-square overflow-hidden rounded-md bg-cream">
        {product.imageUrl ? (
          <Image
            src={product.imageUrl}
            alt={`${product.name}, ${product.unitLabel}`}
            fill
            sizes="(min-width: 1280px) 220px, (min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
            className={cn(
              "object-cover transition-transform duration-320 ease-enter motion-safe:group-hover:scale-103",
              outOfStock && "opacity-50 grayscale",
            )}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-stone-400">
            <Package className="size-10" strokeWidth={1.5} aria-hidden="true" />
            <span className="sr-only">No photo yet</span>
          </div>
        )}
        {corner ? <div className="absolute top-1 right-1 z-10">{corner}</div> : null}
        {off > 0 && !outOfStock ? (
          <Badge tone="offer" className="absolute top-2 left-2">
            {off}% off
          </Badge>
        ) : null}
      </div>

      <div className="mt-3 flex flex-1 flex-col">
        <h3 className="line-clamp-2 text-body-sm font-medium text-ink-900">
          <Link href={product.href} className="after:absolute after:inset-0 focus-visible:outline-none">
            {product.name}
          </Link>
        </h3>
        <p className="mt-0.5 text-caption text-ink-600">{product.unitLabel}</p>

        <div className="mt-auto pt-2">
          <PriceTag price={product.price} compareAt={product.compareAtPrice} hideDiscount />
          <p className="mt-1 h-4 text-caption font-medium">
            {outOfStock ? (
              <span className="text-danger-600">Out of stock</span>
            ) : lowStock ? (
              <span className="text-warning-600">Only {product.stock} left</span>
            ) : null}
          </p>
        </div>

        {/* Sits above the stretched link so the button stays clickable. */}
        <div className="relative z-10 mt-2">{action}</div>
      </div>
    </article>
  );
}
