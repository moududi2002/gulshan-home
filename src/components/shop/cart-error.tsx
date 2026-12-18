"use client";

import { useCart } from "./cart-context";

/** Announces cart update failures (for example a per-order limit) to everyone, screen readers included. */
export function CartError() {
  const { error } = useCart();
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4"
    >
      {error ? (
        <p
          role="alert"
          className="pointer-events-auto rounded-md bg-ink-900 px-4 py-3 text-body-sm text-white shadow-overlay"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
