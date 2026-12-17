import type { Metadata } from "next";
import { ArrowRight, Banknote, Clock, MapPin, Repeat, Store } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { SiteFooter } from "@/components/layout/site-footer";
import { Photo } from "@/components/media/photo";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  PREVIEW_CATEGORIES,
  PREVIEW_FRESH,
  PREVIEW_HOUSEHOLD,
  PREVIEW_PHOTOS,
  PREVIEW_POPULAR,
  PREVIEW_SETTINGS,
} from "@/content/home-preview";
import { PreviewCartProvider, PreviewHeader, ProductShelf } from "./preview-cart";

export const metadata: Metadata = {
  title: "Homepage design preview",
  robots: { index: false, follow: false },
};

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
          className="flex shrink-0 items-center gap-1 text-body-sm font-medium text-green-700 underline-offset-4 hover:underline"
        >
          See all <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}

function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-content px-4 md:px-8", className)}>{children}</div>;
}

const STEPS = [
  {
    title: "Choose your area and slot",
    body: "Pick Gulshan 1, Gulshan 2 or Banani and a one-hour delivery slot, or ASAP when a rider is free.",
  },
  {
    title: "We shop local shops for you",
    body: "Our team collects your items from nearby stores. If something is missing we suggest a substitute.",
  },
  {
    title: "You approve, we deliver",
    body: "Any substitution or price change waits for your approval. Then we pack and bring it to your door.",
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
    title: "Pay on delivery or with bKash",
    body: "Cash on delivery and bKash at launch. You pay the final, approved total.",
  },
  {
    icon: Store,
    title: "From shops you already know",
    body: "We source from local stores and markets around Gulshan and Banani, not a distant warehouse.",
  },
];

export default function HomePreviewPage() {
  const { areas, hours, announcement } = PREVIEW_SETTINGS;

  return (
    <PreviewCartProvider>
      <p className="bg-saffron-100 px-4 py-1.5 text-center text-caption font-medium text-saffron-700">
        Design preview with sample products and prices. Not a live store.
      </p>
      <PreviewHeader announcement={announcement} deliveryArea="Gulshan 2" />

      <main className="flex-1">
        {/* Hero: asymmetric split, real photography on the right */}
        <Container className="grid grid-cols-1 items-center gap-8 pt-8 pb-12 md:grid-cols-12 md:pt-12 md:pb-16">
          <div className="md:col-span-6 lg:col-span-5">
            <p className="flex items-center gap-2 text-body-sm font-medium text-green-700">
              <MapPin className="size-4" aria-hidden="true" />
              {areas.join(" · ")}
            </p>
            <h1 className="mt-4 font-display text-h1 font-semibold text-ink-900 md:text-display">
              Your neighbourhood market, delivered to your door.
            </h1>
            <p className="mt-4 max-w-md text-body text-ink-600">
              Fresh produce, fish, pantry staples and household essentials from local shops. Choose a one-hour
              slot, every day {hours}.
            </p>
            <p lang="bn" className="mt-2 text-body text-ink-600">
              গুলশান ও বনানীর বাজার, এখন আপনার দরজায়।
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="#categories" className={buttonVariants({ size: "lg" })}>
                Start shopping
              </Link>
              <Link href="#coverage" className={buttonVariants({ variant: "secondary", size: "lg" })}>
                Check delivery area
              </Link>
            </div>
          </div>
          <Photo
            {...PREVIEW_PHOTOS.hero}
            priority
            sizes="(min-width: 768px) 55vw, 100vw"
            className="aspect-4/3 rounded-xl md:col-span-6 md:aspect-5/4 lg:col-span-7"
          />
        </Container>

        {/* Categories: horizontal scroll on mobile, grid on desktop */}
        <section id="categories" aria-labelledby="categories-title" className="scroll-mt-24 py-10">
          <Container>
            <h2 id="categories-title" className="mb-5 text-h2 font-semibold">
              Shop by category
            </h2>
            <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-5 md:overflow-visible md:px-0">
              {PREVIEW_CATEGORIES.map((category) => (
                <li key={category.name} className="w-32 shrink-0 snap-start md:w-auto">
                  <Link
                    href={category.href}
                    className="group flex h-full flex-col rounded-lg border border-stone-200 bg-white p-2 transition-colors duration-200 hover:border-green-300"
                  >
                    <Photo
                      photo={category.photo}
                      intent={category.name}
                      sizes="(min-width: 768px) 20vw, 128px"
                      className="aspect-square rounded-md"
                    />
                    <span className="mt-2 px-1 text-body-sm font-medium text-ink-900">{category.name}</span>
                    <span lang="bn" className="px-1 text-caption text-ink-600">
                      {category.nameBn}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Container>
        </section>

        <section aria-label="Popular products" className="py-10">
          <Container>
            <SectionHeading title="Popular in Gulshan this week" href="#" />
            <ProductShelf products={PREVIEW_POPULAR} className="lg:grid-cols-5" />
          </Container>
        </section>

        {/* Fresh: editorial split with a photo, products beside it */}
        <section aria-label="Fresh fruits and vegetables" className="bg-green-50 py-12 md:py-16">
          <Container className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <h2 className="font-display text-h1 font-semibold text-green-900">Fresh fruits & vegetables</h2>
              <p lang="bn" className="text-body text-green-800">
                প্রতিদিন সকালে বাজার থেকে
              </p>
              <p className="mt-3 text-body text-ink-600">
                Bought from local markets the morning of your delivery. Weighed items are charged by actual
                weight, and we show the final amount before you pay.
              </p>
              <Photo
                {...PREVIEW_PHOTOS.fresh}
                sizes="(min-width: 1024px) 33vw, 100vw"
                className="mt-6 aspect-video rounded-lg lg:aspect-4/3"
              />
            </div>
            <div className="lg:col-span-8 lg:self-end">
              <ProductShelf
                products={PREVIEW_FRESH}
                className="md:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4"
              />
            </div>
          </Container>
        </section>

        <section aria-label="Household essentials" className="py-10">
          <Container>
            <SectionHeading title="Household essentials" subtitleBn="ঘরের দরকারি জিনিস" href="#" />
            <ProductShelf products={PREVIEW_HOUSEHOLD} />
          </Container>
        </section>

        {/* Offers band */}
        <section aria-label="Special offers" className="py-6">
          <Container>
            <div className="grid grid-cols-1 overflow-hidden rounded-xl bg-saffron-100 md:grid-cols-2">
              <div className="flex flex-col justify-center p-6 md:p-10">
                <p className="text-caption font-semibold tracking-wide text-saffron-700 uppercase">
                  This week&apos;s offers
                </p>
                <h2 className="mt-2 font-display text-h1 font-semibold text-ink-900">
                  Stock up on pantry staples
                </h2>
                <p className="mt-3 max-w-sm text-body text-ink-600">
                  Rice, lentils and cooking oil at reduced prices while stock lasts. Offers are set by our
                  team and shown on each product.
                </p>
                <Link href="#" className={cn(buttonVariants(), "mt-6 self-start")}>
                  View offers
                </Link>
              </div>
              <Photo
                {...PREVIEW_PHOTOS.offers}
                sizes="(min-width: 768px) 50vw, 100vw"
                className="aspect-video md:aspect-auto md:min-h-72"
              />
            </div>
          </Container>
        </section>

        {/* How it works: delivery photo beside numbered steps */}
        <section aria-labelledby="how-title" className="py-12 md:py-16">
          <Container className="grid grid-cols-1 items-center gap-8 md:grid-cols-12 md:gap-12">
            <Photo
              {...PREVIEW_PHOTOS.delivery}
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

        {/* Coverage */}
        <section
          id="coverage"
          aria-labelledby="coverage-title"
          className="scroll-mt-24 border-y border-stone-200 bg-white py-12 md:py-16"
        >
          <Container className="grid grid-cols-1 items-center gap-8 md:grid-cols-2">
            <div>
              <h2 id="coverage-title" className="text-h2 font-semibold">
                Where we deliver
              </h2>
              <p className="mt-2 max-w-md text-body text-ink-600">
                We currently deliver to three neighbourhoods. More areas will be added as we grow.
              </p>
            </div>
            <div>
              <ul className="divide-y divide-stone-200 border-y border-stone-200">
                {areas.map((area) => (
                  <li key={area} className="flex items-center justify-between py-3">
                    <span className="flex items-center gap-2 text-body font-medium">
                      <MapPin className="size-4 text-green-700" aria-hidden="true" />
                      {area}
                    </span>
                    <span className="text-body-sm text-ink-600">Delivering now</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 flex items-start gap-2 text-body-sm text-ink-600">
                <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  Every day, <span className="tabular-nums">{hours}</span>. Fees depend on your area and are
                  shown at checkout.
                </span>
              </p>
            </div>
          </Container>
        </section>

        {/* Why Gulshan Home: local sourcing photo, concrete promises, no invented numbers */}
        <section aria-labelledby="why-title" className="py-12 md:py-16">
          <Container className="grid grid-cols-1 items-center gap-8 md:grid-cols-12 md:gap-12">
            <div className="md:order-last md:col-span-5">
              <Photo
                {...PREVIEW_PHOTOS.sourcing}
                sizes="(min-width: 768px) 40vw, 100vw"
                className="aspect-4/3 rounded-lg md:aspect-4/5"
              />
            </div>
            <div className="md:col-span-7">
              <h2 id="why-title" className="max-w-xl font-display text-h1 font-semibold">
                Why neighbours shop with Gulshan Home
              </h2>
              <dl className="mt-8 flex flex-col gap-6">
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
            </div>
          </Container>
        </section>

        {/* Newsletter: layout only; subscription is wired up with the notifications service */}
        <section aria-labelledby="news-title" className="pb-16">
          <Container>
            <div className="flex flex-col gap-6 rounded-xl border border-stone-200 bg-white p-6 md:flex-row md:items-center md:justify-between md:p-10">
              <div>
                <h2 id="news-title" className="text-h2 font-semibold">
                  Weekly offers by email
                </h2>
                <p className="mt-1 text-body text-ink-600">
                  One email a week with new offers in your area. Unsubscribe any time.
                </p>
              </div>
              <form className="flex w-full max-w-md gap-2" aria-describedby="news-note">
                <label htmlFor="news-email" className="sr-only">
                  Email address
                </label>
                <input
                  id="news-email"
                  type="email"
                  required
                  placeholder="you@example.com"
                  disabled
                  className="h-11 min-w-0 flex-1 rounded-md border border-stone-200 bg-stone-100 px-3 text-body"
                />
                <button type="submit" disabled className={buttonVariants()}>
                  Subscribe
                </button>
              </form>
            </div>
            <p id="news-note" className="mt-2 text-caption text-ink-600">
              Preview: sign-up opens when email notifications are connected.
            </p>
          </Container>
        </section>
      </main>

      <SiteFooter areas={areas} hours={hours} />
    </PreviewCartProvider>
  );
}
