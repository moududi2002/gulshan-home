"use client";

import { Heart } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, type ReactNode, useCallback, useContext, useState } from "react";
import { cn } from "@/lib/utils";
import { api } from "./api";

type WishlistState = {
  signedIn: boolean;
  has: (productId: string) => boolean;
  toggle: (productId: string) => Promise<void>;
};

const WishlistContext = createContext<WishlistState | null>(null);

/** Saved product ids for the signed-in customer, so every product card can show its heart. */
export function WishlistProvider({
  signedIn,
  initial,
  children,
}: {
  signedIn: boolean;
  initial: string[];
  children: ReactNode;
}) {
  const [ids, setIds] = useState(() => new Set(initial));
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setIds(new Set(initial));
  }
  const toggle = useCallback(async (productId: string) => {
    let adding = false;
    setIds((s) => {
      const next = new Set(s);
      adding = !next.has(productId);
      if (adding) next.add(productId);
      else next.delete(productId);
      return next;
    });
    try {
      await api(adding ? "PUT" : "DELETE", `/api/v1/me/wishlist/${productId}`);
    } catch {
      // Put it back as it was; the heart shows the true state again.
      setIds((s) => {
        const next = new Set(s);
        if (adding) next.delete(productId);
        else next.add(productId);
        return next;
      });
    }
  }, []);
  return (
    <WishlistContext.Provider value={{ signedIn, has: (id) => ids.has(id), toggle }}>
      {children}
    </WishlistContext.Provider>
  );
}

export function useWishlist() {
  return useContext(WishlistContext);
}

/** Small heart over a product card's photo. Guests get a link to sign in instead. */
export function CardHeart({ productId, productName }: { productId: string; productName: string }) {
  const w = useWishlist();
  const path = usePathname();
  if (!w) return null;
  const cls =
    "flex size-11 items-center justify-center rounded-full bg-white/90 text-ink-900 shadow-card transition-colors duration-120 hover:text-green-700";
  if (!w.signedIn)
    return (
      <Link href={`/login?next=${encodeURIComponent(path)}`} className={cls}>
        <Heart className="size-5" aria-hidden="true" />
        <span className="sr-only">Sign in to save {productName}</span>
      </Link>
    );
  const saved = w.has(productId);
  return (
    <button
      type="button"
      aria-pressed={saved}
      onClick={() => void w.toggle(productId)}
      className={cn(cls, saved && "text-green-700")}
    >
      <Heart className={cn("size-5", saved && "fill-current")} aria-hidden="true" />
      <span className="sr-only">Save {productName} to wishlist</span>
    </button>
  );
}
