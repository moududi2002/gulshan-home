"use client";

import { AlertCircle, Package, ShoppingBag } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { AddToCartButton } from "@/components/product/add-to-cart-button";
import { buttonVariants } from "@/components/ui/button";
import { formatPaisa } from "@/lib/money";
import { cn } from "@/lib/utils";
import { cartRequest, useCart } from "./cart-context";

const ISSUE_TEXT: Record<string, string> = {
  unavailable: "No longer sold. Remove it to continue.",
  out_of_stock: "Out of stock in your area right now.",
  over_limit: "More than the per-order limit. Lower the quantity.",
};

const PREFERENCES = [
  { value: "best_match", label: "Suggest a similar item" },
  { value: "call_me", label: "Call me first" },
  { value: "no_substitute", label: "Don't replace, skip it" },
] as const;

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={cn(
        "flex justify-between gap-4",
        strong ? "text-body font-semibold" : "text-body-sm text-ink-600",
      )}
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** Full cart: lines with steppers and substitution choice, and the fee estimate for the area. */
export function CartView({ signedIn }: { signedIn: boolean }) {
  const { cart, quantityOf, setQuantity, replace } = useCart();
  const [prefError, setPrefError] = useState<string | null>(null);
  const est = cart.estimate;

  async function setPreference(variantId: string, quantity: number, substitutionPreference: string) {
    setPrefError(null);
    try {
      replace(
        await cartRequest("PUT", "/api/v1/cart/items", { variantId, quantity, substitutionPreference }),
      );
    } catch (e) {
      setPrefError(e instanceof Error ? e.message : "Could not save your choice.");
    }
  }

  if (cart.lines.length === 0)
    return (
      <div className="flex flex-col items-center rounded-lg border border-dashed border-stone-400 bg-white px-6 py-16 text-center">
        <ShoppingBag className="size-10 text-green-700" strokeWidth={1.5} aria-hidden="true" />
        <h2 className="mt-3 text-h3 font-semibold">Your cart is empty</h2>
        <p className="mt-1 text-body text-ink-600">Add groceries and essentials from local shops near you.</p>
        <Link href="/shop" className={buttonVariants({ className: "mt-5" })}>
          Start shopping
        </Link>
      </div>
    );

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
      <section aria-label="Items" className="lg:col-span-8">
        <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
          {cart.lines.map((l) => (
            <li key={l.variantId} className="flex gap-4 p-4">
              <div className="relative size-20 shrink-0 overflow-hidden rounded-md bg-cream">
                {l.image ? (
                  <Image src={l.image.url} alt={l.image.altEn} fill sizes="80px" className="object-cover" />
                ) : (
                  <Package
                    className="m-auto mt-6 size-8 text-stone-400"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/p/${l.productSlug}`} className="text-body font-medium hover:text-green-700">
                      {l.productNameEn}
                    </Link>
                    <p className="text-caption text-ink-600">
                      {l.variantLabel} · {formatPaisa(l.unitPricePaisa)} each
                      {l.soldBy === "weight" ? " (charged by actual weight)" : ""}
                    </p>
                  </div>
                  <p className="text-body font-semibold tabular-nums">{formatPaisa(l.lineTotalPaisa)}</p>
                </div>
                {l.issues.map((i) => (
                  <p key={i} className="flex items-center gap-1.5 text-caption font-medium text-danger-600">
                    <AlertCircle className="size-4" aria-hidden="true" />
                    {ISSUE_TEXT[i] ?? i}
                  </p>
                ))}
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <label className="flex flex-col gap-1 text-caption text-ink-600">
                    If it is not available
                    <select
                      value={
                        l.substitutionPreference === "specific_item" ? "best_match" : l.substitutionPreference
                      }
                      onChange={(e) => setPreference(l.variantId, l.quantity, e.target.value)}
                      className="h-11 rounded-sm border border-stone-200 bg-white px-2 text-body-sm text-ink-900"
                    >
                      {PREFERENCES.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="w-36">
                    <AddToCartButton
                      productName={`${l.productNameEn} ${l.variantLabel}`}
                      quantity={quantityOf(l.variantId)}
                      max={l.issues.includes("unavailable") ? 0 : l.maxPerOrder}
                      onQuantityChange={(next) => void setQuantity(l.variantId, next)}
                    />
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
        {prefError ? (
          <p role="alert" className="mt-2 text-body-sm text-danger-600">
            {prefError}
          </p>
        ) : null}
      </section>

      <aside aria-labelledby="summary-title" className="lg:col-span-4">
        <div className="rounded-lg border border-stone-200 bg-white p-5 lg:sticky lg:top-28">
          <h2 id="summary-title" className="text-h3 font-semibold">
            Order summary
          </h2>
          {est ? (
            <dl className="mt-4 flex flex-col gap-2">
              <Row label={`Items (${cart.itemCount})`} value={formatPaisa(est.itemsSubtotalPaisa)} />
              <Row
                label={`Delivery to ${cart.zone?.nameEn}`}
                value={est.deliveryFeePaisa ? formatPaisa(est.deliveryFeePaisa) : "Free"}
              />
              {est.smallOrderFeePaisa ? (
                <Row label="Small order fee" value={formatPaisa(est.smallOrderFeePaisa)} />
              ) : null}
              {est.roundingPaisa ? (
                <Row label="Rounding (cash)" value={formatPaisa(est.roundingPaisa)} />
              ) : null}
              <div className="mt-2 border-t border-stone-200 pt-3">
                <Row label="Estimated total" value={formatPaisa(est.grandTotalPaisa)} strong />
              </div>
              {est.blockers.includes("below_min_order") ? (
                <p className="text-body-sm text-danger-600">Your order is below the minimum for this area.</p>
              ) : null}
              {!est.codAvailable ? (
                <p className="text-body-sm text-warning-600">
                  Cash on delivery is not available for this amount.
                </p>
              ) : null}
            </dl>
          ) : (
            <p className="mt-3 text-body-sm text-ink-600">
              <Link href="/delivery-area" className="font-medium text-green-700 underline">
                Choose your delivery area
              </Link>{" "}
              to see fees and stock.
            </p>
          )}
          <p className="mt-4 text-caption text-ink-600">
            Weighed items and any missing items can change the final amount. Fees never go up after you order.
          </p>
          <Link
            href={signedIn ? "/checkout" : "/login?next=/checkout"}
            aria-disabled={!cart.canCheckout}
            className={buttonVariants({
              size: "lg",
              className: cn("mt-5 w-full", !cart.canCheckout && "pointer-events-none opacity-50"),
            })}
          >
            {signedIn ? "Go to checkout" : "Sign in to check out"}
          </Link>
        </div>
      </aside>
    </div>
  );
}
