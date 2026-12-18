"use client";

import { ShoppingBag } from "lucide-react";
import { domAnimation, LazyMotion, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import Link from "next/link";

/** Cart icon with a count badge that pulses once (1 → 1.15 → 1) when the count changes. */
export function CartLink({ count }: { count: number }) {
  const reduceMotion = useReducedMotion();
  const label = count === 1 ? "Cart, 1 item" : `Cart, ${count} items`;

  return (
    <Link
      href="/cart"
      aria-label={label}
      className="relative flex size-11 items-center justify-center rounded-md text-ink-900 transition-colors duration-120 hover:bg-stone-100"
    >
      <ShoppingBag className="size-6" strokeWidth={1.5} aria-hidden="true" />
      {count > 0 ? (
        <LazyMotion features={domAnimation} strict>
          <m.span
            key={count}
            initial={reduceMotion ? false : { scale: 1 }}
            animate={reduceMotion ? undefined : { scale: [1, 1.15, 1] }}
            transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
            aria-hidden="true"
            className="absolute top-1 right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1 text-caption font-semibold text-white tabular-nums"
          >
            {count > 99 ? "99+" : count}
          </m.span>
        </LazyMotion>
      ) : null}
    </Link>
  );
}
