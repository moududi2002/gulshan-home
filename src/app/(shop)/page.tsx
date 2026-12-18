import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { ArrowRight, Banknote, Clock, MapPin, Repeat, Store } from "lucide-react";
import Link from "next/link";
import { Photo } from "@/components/media/photo";
import { Container } from "@/components/shop/container";
import { ProductShelf } from "@/components/shop/product-grid";
import { buttonVariants } from "@/components/ui/button";
import { CATEGORY_PHOTOS, SITE_PHOTOS } from "@/content/site-photos";
import { getCategoryTree, listProducts } from "@/server/modules/catalog/catalog.query";
import { getShopContext } from "@/server/web/shop-context";
import { getSiteInfo, joinAnd } from "@/server/web/site-info";

const STEPS = [
  {
    title: "Choose your area and slot",
    body: "Pick your area and a one-hour delivery slot, or ASAP when a rider is free.",
  },
  {
    title: "We shop local shops for you",
    body: "Our team collects your items from nearby stores. If something is missing we suggest a substitute.",
  },
  {
    title: "You approve, we deliver",
    body: "A substitution or a higher price waits for your approval. Then we pack and bring it to your door.",
  },
];

const PROMISES = [
  {
    icon: Repeat,
    title: "No surprise substitutions",
    body: "If an item is unavailable, you choose: accept the suggestion, skip it, or ask us to call you.",
  },
  {
    icon: Banknote,
    title: "Pay the final, approved total",
    body: "Pay cash on delivery. If items are missing, your total goes down; fees never go up after you order.",
  },
  {
    icon: Store,
    title: "From shops you already know",
    body: "We source from local stores and markets around your area, not a distant warehouse.",
  },
];

function SectionHeading({ title, subtitleBn, href }: { title: string; subtitleBn?: string; href?: string }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div>
        <h2 className="text-h2 font-semibold text-ink-900">{title}</h2>
        {subtitleBn ? (
          <p lang="bn" className="text-body-sm text-ink-600">
            {subtitleBn}
          </p>
        ) : null}
      </div>
      {href ? (
        <Link
          href={href}
          className="flex min-h-11 shrink-0 items-center gap-1 text-body-sm font-medium text-green-700 underline-offset-4 hover:underline"
        >
          See all<span className="sr-only"> {title}</span>{" "}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}

async function HomePageContent() {
  const { db, zoneCode } = await getShopContext();
  // A category hidden by the admin simply drops its shelf.
  const shelf = (category: string) =>
    listProducts(db, { category, zone: zoneCode ?? undefined, page: 1, limit: 8 }).catch(() => ({
      items: [],
    }));
  const [site, tree, fresh, staples, household] = await Promise.all([
    getSiteInfo(db),
    getCategoryTree(db),
    shelf("fruits-vegetables"),
    shelf("rice-lentils-essentials"),
    shelf("household-cleaning"),
  ]);

  return (
    <>
      <Container className="grid grid-cols-1 items-center gap-8 pt-8 pb-12 md:grid-cols-12 md:pt-12 md:pb-16">
        <div className="md:col-span-6 lg:col-span-5">
          <p className="flex items-center gap-2 text-body-sm font-medium text-green-700">
            <MapPin className="size-4" aria-hidden="true" />
            {site.areas.join(" · ")}
          </p>
          <h1 className="mt-4 font-display text-h1 font-semibold text-ink-900 md:text-display">
            Your neighbourhood market, delivered to your door.
          </h1>
          <p className="mt-4 max-w-md text-body text-ink-600">
            Fresh produce, fish, pantry staples and household essentials from local shops. Choose a one-hour
            slot, every day {site.hoursLabel}.
          </p>
          <p lang="bn" className="mt-2 text-body text-ink-600">
            গুলশান ও বনানীর বাজার, এখন আপনার দরজায়।
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/shop" className={buttonVariants({ size: "lg" })}>
              Start shopping
            </Link>
            <Link href="/delivery-area" className={buttonVariants({ variant: "secondary", size: "lg" })}>
              {zoneCode ? "Change delivery area" : "Choose delivery area"}
            </Link>
          </div>
        </div>
        <Photo
          photo={SITE_PHOTOS.hero}
          intent="Fresh fruit and vegetables"
          priority
          sizes="(min-width: 768px) 55vw, 100vw"
          className="aspect-4/3 rounded-xl md:col-span-6 md:aspect-5/4 lg:col-span-7"
        />
      </Container>

      {tree.length ? (
        <section aria-labelledby="categories-title" className="py-10">
          <Container>
            <h2 id="categories-title" className="mb-5 text-h2 font-semibold">
              Shop by category
            </h2>
            <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-6 md:overflow-visible md:px-0">
              {tree.map((c) => (
                <li key={c.slug} className="w-32 shrink-0 snap-start md:w-auto">
                  <Link
                    href={`/c/${c.slug}`}
                    className="group flex h-full flex-col rounded-lg border border-stone-200 bg-white p-2 transition-colors duration-200 hover:border-green-300"
                  >
                    <Photo
                      photo={
                        c.imageUrl
                          ? { src: c.imageUrl, alt: c.nameEn, credit: "Gulshan Home" }
                          : CATEGORY_PHOTOS[c.slug]
                      }
                      intent={c.nameEn}
                      sizes="(min-width: 768px) 16vw, 128px"
                      className="aspect-square rounded-md"
                    />
                    <span className="mt-2 px-1 text-body-sm font-medium text-ink-900">{c.nameEn}</span>
                    <span lang="bn" className="px-1 text-caption text-ink-600">
                      {c.nameBn}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Container>
        </section>
      ) : null}

      {fresh.items.length ? (
        <section aria-label="Fresh fruits and vegetables" className="bg-green-50 py-12 md:py-16">
          <Container className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <h2 className="font-display text-h1 font-semibold text-green-900">Fresh fruits & vegetables</h2>
              <p lang="bn" className="text-body text-green-800">
                প্রতিদিন সকালে বাজার থেকে
              </p>
              <p className="mt-3 text-body text-ink-600">
                Weighed items are charged by actual weight, and never more than a small margin over what you
                ordered. You see the final amount before you pay.
              </p>
              <Link
                href="/c/fruits-vegetables"
                className="mt-2 inline-flex min-h-11 items-center gap-1 text-body-sm font-medium text-green-700 underline-offset-4 hover:underline"
              >
                See all fruits & vegetables <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <Photo
                photo={SITE_PHOTOS.fresh}
                intent="Leafy greens and vegetables"
                sizes="(min-width: 1024px) 33vw, 100vw"
                className="mt-6 hidden aspect-4/3 rounded-lg lg:block"
              />
            </div>
            <div className="lg:col-span-8 lg:self-end">
              <ProductShelf products={fresh.items} className="md:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4" />
            </div>
          </Container>
        </section>
      ) : null}

      {staples.items.length ? (
        <section aria-label="Rice, lentils and essentials" className="py-10">
          <Container>
            <SectionHeading
              title="Rice, lentils & essentials"
              subtitleBn="চাল, ডাল ও নিত্যপণ্য"
              href="/c/rice-lentils-essentials"
            />
            <ProductShelf products={staples.items} />
          </Container>
        </section>
      ) : null}

      {household.items.length ? (
        <section aria-label="Household essentials" className="py-10">
          <Container>
            <SectionHeading
              title="Household essentials"
              subtitleBn="ঘরের দরকারি জিনিস"
              href="/c/household-cleaning"
            />
            <ProductShelf products={household.items} />
          </Container>
        </section>
      ) : null}

      <section aria-labelledby="how-title" className="py-12 md:py-16">
        <Container className="grid grid-cols-1 items-center gap-8 md:grid-cols-12 md:gap-12">
          <Photo
            photo={SITE_PHOTOS.sourcing}
            intent="A local grocery market"
            sizes="(min-width: 768px) 40vw, 100vw"
            className="aspect-4/3 rounded-lg md:col-span-5"
          />
          <div className="md:col-span-7">
            <h2 id="how-title" className="text-h2 font-semibold">
              How it works
            </h2>
            <ol className="mt-6 flex flex-col gap-6">
              {STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-4 border-t border-stone-200 pt-4">
                  <span className="font-display text-h2 font-semibold text-green-700 tabular-nums">
                    0{index + 1}
                  </span>
                  <div>
                    <h3 className="text-h3 font-semibold">{step.title}</h3>
                    <p className="mt-1 text-body text-ink-600">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </Container>
      </section>

      <section
        id="coverage"
        aria-labelledby="coverage-title"
        className="border-y border-stone-200 bg-white py-12 md:py-16"
      >
        <Container className="grid grid-cols-1 items-center gap-8 md:grid-cols-2">
          <div>
            <h2 id="coverage-title" className="text-h2 font-semibold">
              Where we deliver
            </h2>
            <p className="mt-2 max-w-md text-body text-ink-600">
              We deliver to {joinAnd(site.areas)}. More areas will be added as we grow.
            </p>
            <Link
              href="/delivery-area"
              className={buttonVariants({ variant: "secondary", className: "mt-5" })}
            >
              Check your area
            </Link>
          </div>
          <div>
            <ul className="divide-y divide-stone-200 border-y border-stone-200">
              {site.zones.map((z) => (
                <li key={z.code} className="flex items-center justify-between py-3">
                  <span className="flex items-center gap-2 text-body font-medium">
                    <MapPin className="size-4 text-green-700" aria-hidden="true" />
                    {z.nameEn}
                  </span>
                  <span lang="bn" className="text-body-sm text-ink-600">
                    {z.nameBn}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 flex items-start gap-2 text-body-sm text-ink-600">
              <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                Every day, <span className="tabular-nums">{site.hoursLabel}</span>. Fees depend on your area
                and are shown in your cart before you order.
              </span>
            </p>
          </div>
        </Container>
      </section>

      <section aria-labelledby="why-title" className="py-12 md:py-16">
        <Container>
          <h2 id="why-title" className="max-w-xl font-display text-h1 font-semibold">
            Why neighbours shop with Gulshan Home
          </h2>
          <dl className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
            {PROMISES.map(({ icon: Icon, title, body }) => (
              <div key={title} className="border-t border-stone-200 pt-4">
                <dt className="flex items-center gap-2 text-h3 font-semibold">
                  <Icon className="size-5 text-green-700" strokeWidth={1.75} aria-hidden="true" />
                  {title}
                </dt>
                <dd className="mt-1 text-body text-ink-600">{body}</dd>
              </div>
            ))}
          </dl>
        </Container>
      </section>
    </>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <HomePageContent />
    </Suspense>
  );
}
