"use client";

import { Minus, Plus } from "lucide-react";
import { AnimatePresence, domAnimation, LazyMotion, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@/lib/utils";

export type AddToCartButtonProps = {
  /** Product name, used in accessible labels ("Add Miniket Rice 5 kg to cart"). */
  productName: string;
  quantity: number;
  /** Highest quantity allowed: stock on hand or the per-order limit. */
  max: number;
  onQuantityChange: (next: number) => void;
  disabled?: boolean;
  className?: string;
};

const enter = [0.2, 0.8, 0.2, 1] as const;

/**
 * Signature interaction: "Add" morphs into a quantity stepper after the first
 * add. The parent owns the quantity so cart updates can be optimistic.
 */
export function AddToCartButton({
  productName,
  quantity,
  max,
  onQuantityChange,
  disabled = false,
  className,
}: AddToCartButtonProps) {
  const reduceMotion = useReducedMotion();
  const transition = reduceMotion ? { duration: 0 } : { duration: 0.2, ease: enter };
  const atMax = quantity >= max;
  const soldOut = max <= 0;

  return (
    // LazyMotion with the small DOM feature set keeps the shared JS down (no layout animations used).
    <LazyMotion features={domAnimation} strict>
      <div className={cn("relative h-10 w-full", className)}>
        <AnimatePresence initial={false} mode="popLayout">
          {quantity === 0 ? (
            <m.button
              key="add"
              type="button"
              disabled={disabled || soldOut}
              onClick={() => onQuantityChange(1)}
              aria-label={soldOut ? `Sold out: ${productName}` : `Add ${productName} to cart`}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={transition}
              className={cn(
                "flex h-10 w-full items-center justify-center gap-1.5 rounded-md border border-green-700 bg-white text-body-sm font-medium text-green-700",
                "transition-colors duration-120 ease-enter hover:bg-green-50 active:scale-98",
                "disabled:pointer-events-none disabled:border-stone-200 disabled:text-ink-600",
              )}
            >
              {soldOut ? (
                "Sold out"
              ) : (
                <>
                  <Plus className="size-4" aria-hidden="true" />
                  Add
                </>
              )}
            </m.button>
          ) : (
            <m.div
              key="stepper"
              role="group"
              aria-label={`Quantity of ${productName}`}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={transition}
              className="flex h-10 w-full items-center justify-between rounded-md bg-brand text-white"
            >
              <button
                type="button"
                onClick={() => onQuantityChange(quantity - 1)}
                disabled={disabled}
                aria-label={quantity === 1 ? `Remove ${productName} from cart` : `Decrease quantity`}
                className="flex h-10 w-11 items-center justify-center rounded-md transition-colors duration-120 hover:bg-brand-hover disabled:opacity-50"
              >
                <Minus className="size-4" aria-hidden="true" />
              </button>
              <m.span
                key={quantity}
                initial={reduceMotion ? false : { y: 6, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={transition}
                aria-live="polite"
                className="text-body-sm font-semibold tabular-nums"
              >
                {quantity}
                <span className="sr-only"> in cart</span>
              </m.span>
              <button
                type="button"
                onClick={() => onQuantityChange(quantity + 1)}
                disabled={disabled || atMax}
                aria-label={atMax ? "Maximum quantity reached" : "Increase quantity"}
                className="flex h-10 w-11 items-center justify-center rounded-md transition-colors duration-120 hover:bg-brand-hover disabled:opacity-50"
              >
                <Plus className="size-4" aria-hidden="true" />
              </button>
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </LazyMotion>
  );
}
