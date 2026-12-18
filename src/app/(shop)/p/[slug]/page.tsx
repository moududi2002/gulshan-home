import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Package } from "lucide-react";
import { Container } from "@/components/shop/container";
import { ProductBuyBox } from "@/components/shop/product-buy-box";
import { ProductReviews } from "@/components/shop/product-reviews";
import { WishlistButton } from "@/components/shop/wishlist-button";
import { getDb } from "@/server/db/client";
import { isAppError } from "@/server/http/errors";
import { getProductBySlug } from "@/server/modules/catalog/catalog.query";
import { isInWishlist } from "@/server/modules/wishlist/wishlist.service";
import { getShopContext } from "@/server/web/shop-context";

async function load(slug: string, zone?: string) {
  try {
    return await getProductBySlug(getDb(), slug, zone);
  } catch (e) {
    if (isAppError(e) && e.code === "not_found") notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: PageProps<"/p/[slug]">): Promise<Metadata> {
  await connection(); // reads the live catalog, never at build time
  const p = await load((await params).slug);
  return { title: p.nameEn, description: p.descriptionEn ?? undefined };
}

async function ProductPageContent({ params }: PageProps<"/p/[slug]">) {
  const { slug } = await params;
  const { db, zoneCode, userId } = await getShopContext();
  const p = await load(slug, zoneCode ?? undefined);
  const saved = userId ? await isInWishlist(db, userId, p.id) : false;
  const [main, ...rest] = p.images;

  return (
    <Container className="py-8">
      <nav aria-label="Breadcrumb" className="text-body-sm text-ink-600">
        <Link href="/shop" className="inline-flex min-h-11 items-center hover:text-green-700">
          Shop
        </Link>
        <span aria-hidden="true"> / </span>
        <Link
          href={`/c/${p.category.slug}`}
          className="inline-flex min-h-11 items-center hover:text-green-700"
        >
          {p.category.nameEn}
        </Link>
      </nav>
      <div className="mt-4 grid grid-cols-1 gap-8 md:grid-cols-2 lg:gap-12">
        <div>
          <div className="relative aspect-square overflow-hidden rounded-lg border border-stone-200 bg-white">
            {main ? (
              <Image
                src={main.url}
                alt={main.altEn}
                fill
                priority
                sizes="(min-width: 768px) 50vw, 100vw"
                className="object-cover"
              />
            ) : (
              <div className="flex h-full items-center justify-center text-stone-400">
                <Package className="size-16" strokeWidth={1.25} aria-hidden="true" />
                <span className="sr-only">No photo yet</span>
              </div>
            )}
          </div>
          {rest.length ? (
            <ul className="mt-3 grid grid-cols-4 gap-2">
              {rest.slice(0, 4).map((img) => (
                <li
                  key={img.url}
                  className="relative aspect-square overflow-hidden rounded-md border border-stone-200 bg-white"
                >
                  <Image src={img.url} alt={img.altEn} fill sizes="25vw" className="object-cover" />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div>
          {p.brand ? <p className="text-body-sm font-medium text-green-700">{p.brand}</p> : null}
          <h1 className="mt-1 font-display text-h1 font-semibold">{p.nameEn}</h1>
          <p lang="bn" className="text-body text-ink-600">
            {p.nameBn}
          </p>
          <div className="mt-6">
            <ProductBuyBox product={{ ...p, image: main ?? null }} zoneChosen={!!zoneCode} />
          </div>
          <div className="mt-4">
            <WishlistButton
              productId={p.id}
              productName={p.nameEn}
              initialSaved={saved}
              signedIn={!!userId}
              returnTo={`/p/${p.slug}`}
            />
          </div>
          {p.descriptionEn ? (
            <section aria-labelledby="about" className="mt-8 border-t border-stone-200 pt-6">
              <h2 id="about" className="text-h3 font-semibold">
                About this product
              </h2>
              <p className="mt-2 text-body whitespace-pre-line text-ink-600">{p.descriptionEn}</p>
              {p.descriptionBn ? (
                <p lang="bn" className="mt-2 text-body whitespace-pre-line text-ink-600">
                  {p.descriptionBn}
                </p>
              ) : null}
            </section>
          ) : null}
          <p className="mt-8 rounded-md bg-green-50 p-4 text-body-sm text-green-900">
            Sourced from a local shop near you on the day of delivery. If it is not available, we ask before
            changing anything, the way you choose in your cart.
          </p>
        </div>
      </div>
      <ProductReviews db={db} productId={p.id} slug={p.slug} userId={userId} />
    </Container>
  );
}

export default function ProductPage(props: PageProps<"/p/[slug]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProductPageContent {...props} />
    </Suspense>
  );
}
