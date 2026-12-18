import { Suspense } from "react";
import { SiteFooter } from "@/components/layout/site-footer";
import { CartProvider } from "@/components/shop/cart-context";
import { CartError } from "@/components/shop/cart-error";
import { ShopHeader } from "@/components/shop/shop-header";
import { WishlistProvider } from "@/components/shop/wishlist-context";
import { Skeleton } from "@/components/ui/skeleton";
import { getShopContext } from "@/server/web/shop-context";
import { getSiteInfo } from "@/server/web/site-info";
import { wishlistProductIds } from "@/server/modules/wishlist/wishlist.service";

async function ShopFrame({ children }: { children: React.ReactNode }) {
  const { db, cart, userId } = await getShopContext();
  const [site, saved] = await Promise.all([
    getSiteInfo(db),
    userId ? wishlistProductIds(db, userId) : Promise.resolve([] as string[]),
  ]);
  return (
    <CartProvider initial={cart}>
      <WishlistProvider signedIn={!!userId} initial={saved}>
        <ShopHeader announcement={site.announcement} />
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter areas={site.areas} hours={site.hoursLabel} />
        <CartError />
      </WishlistProvider>
    </CartProvider>
  );
}

function FrameFallback() {
  return (
    <div aria-busy="true" aria-label="Loading" className="flex flex-1 flex-col">
      <div className="h-20 border-b border-stone-200" />
      <div className="mx-auto grid w-full max-w-content grid-cols-2 gap-3 px-4 py-8 md:grid-cols-4 md:px-8">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="aspect-3/4 rounded-lg" />
        ))}
      </div>
    </div>
  );
}

/** Customer storefront: live cart, delivery area and footer around every shop page. */
export default function ShopLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-white px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <Suspense fallback={<FrameFallback />}>
        <ShopFrame>{children}</ShopFrame>
      </Suspense>
    </>
  );
}
