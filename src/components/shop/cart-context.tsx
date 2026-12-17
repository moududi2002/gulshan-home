"use client";

import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { CartView } from "@/server/modules/cart/cart.service";

/** The server's cart view (prices, limits, issues and the fee estimate all come from it). */
export type ClientCart = CartView;

type CartState = {
  cart: ClientCart;
  /** Item count including changes still on their way to the server. */
  itemCount: number;
  quantityOf: (variantId: string) => number;
  setQuantity: (variantId: string, quantity: number) => Promise<void>;
  error: string | null;
  /** Replace the cart with a server response (after a zone or preference change). */
  replace: (cart: ClientCart) => void;
};

const CartContext = createContext<CartState | null>(null);

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart must be used inside CartProvider");
  return value;
}

/** Sends a cart change and returns the server's new cart, or throws with its message. */
export async function cartRequest(method: "PUT" | "DELETE", path: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? "Something went wrong. Please try again.");
  return data.cart as ClientCart;
}

/**
 * Optimistic cart: steppers and the header count change at once; the server's answer then
 * replaces the local copy. On failure the server's cart is loaded again and the error shown.
 */
export function CartProvider({ initial, children }: { initial: ClientCart; children: ReactNode }) {
  const [cart, setCart] = useState(initial);
  // A server refresh (sign-in, order placed) sends a new cart: adopt it.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setCart(initial);
  }
  const [pending, setPending] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const seq = useRef<Record<string, number>>({});

  const setQuantity = useCallback(async (variantId: string, quantity: number) => {
    const mine = (seq.current[variantId] = (seq.current[variantId] ?? 0) + 1);
    setError(null);
    setPending((p) => ({ ...p, [variantId]: quantity }));
    const settle = (next?: ClientCart) => {
      if (seq.current[variantId] !== mine) return; // a newer change is on its way
      if (next) setCart(next);
      setPending(({ [variantId]: _done, ...rest }) => (void _done, rest));
    };
    try {
      settle(await cartRequest("PUT", "/api/v1/cart/items", { variantId, quantity }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update your cart.");
      const res = await fetch("/api/v1/cart").catch(() => null);
      settle(res?.ok ? (await res.json()).cart : undefined);
    }
  }, []);

  const value = useMemo<CartState>(() => {
    const server = new Map(cart.lines.map((l) => [l.variantId, l.quantity]));
    const quantityOf = (id: string) => pending[id] ?? server.get(id) ?? 0;
    const ids = new Set([...server.keys(), ...Object.keys(pending)]);
    const itemCount = [...ids].reduce((s, id) => s + quantityOf(id), 0);
    return { cart, itemCount, error, setQuantity, replace: setCart, quantityOf };
  }, [cart, pending, error, setQuantity]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
