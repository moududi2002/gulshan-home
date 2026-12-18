"use client";

import { Heart } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { type ApiError, api } from "./api";

const base =
  "inline-flex min-h-11 items-center gap-2 rounded-md border px-4 text-body-sm font-medium transition-colors duration-120";

/** Save / unsave a product. Guests are sent to sign in and come back to the product. */
export function WishlistButton({
  productId,
  productName,
  initialSaved,
  signedIn,
  returnTo,
  variant = "toggle",
}: {
  productId: string;
  productName: string;
  initialSaved: boolean;
  signedIn: boolean;
  returnTo: string;
  /** "remove" is the plain remove action on the wishlist page itself. */
  variant?: "toggle" | "remove";
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(initialSaved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!signedIn)
    return (
      <Link
        href={`/login?next=${encodeURIComponent(returnTo)}`}
        className={cn(base, "border-stone-200 bg-white text-ink-900 hover:border-green-300")}
      >
        <Heart className="size-5" aria-hidden="true" />
        Sign in to save
      </Link>
    );

  async function toggle() {
    const next = !saved;
    setBusy(true);
    setError(null);
    setSaved(next);
    try {
      await api(next ? "PUT" : "DELETE", `/api/v1/me/wishlist/${productId}`);
      if (variant === "remove") router.refresh();
    } catch (err) {
      setSaved(!next);
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {variant === "remove" ? (
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          className="inline-flex min-h-11 items-center gap-1.5 text-body-sm font-medium text-ink-600 hover:text-danger-600"
        >
          <Heart className="size-4 fill-current" aria-hidden="true" />
          Remove<span className="sr-only"> {productName} from wishlist</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          aria-pressed={saved}
          className={cn(
            base,
            saved
              ? "border-green-700 bg-green-50 text-green-800"
              : "border-stone-200 bg-white text-ink-900 hover:border-green-300",
          )}
        >
          <Heart className={cn("size-5", saved && "fill-current")} aria-hidden="true" />
          {saved ? "Saved to wishlist" : "Save to wishlist"}
        </button>
      )}
      <p aria-live="polite" className="mt-1 text-caption text-danger-600 empty:hidden">
        {error}
      </p>
    </div>
  );
}
