import { ChevronDown, MapPin, Search, UserRound } from "lucide-react";
import Link from "next/link";
import { CartLink } from "./cart-link";

export type SiteHeaderProps = {
  /** Short announcement shown above the header. Comes from business settings. */
  announcement?: string;
  /** The customer's selected delivery area, e.g. "Gulshan 2". Undefined until chosen. */
  deliveryArea?: string;
  cartCount: number;
  /** Prefills the search box on the search results page. */
  searchQuery?: string;
};

function Wordmark() {
  return (
    <Link href="/" className="flex shrink-0 items-baseline gap-1.5 rounded-sm">
      {/* Visible words stay in the accessible name (WCAG 2.5.3): "Gulshan Home, home page". */}
      <span className="font-display text-h3 font-semibold text-green-800 md:text-h2">Gulshan</span>{" "}
      <span className="font-display text-h3 font-medium text-saffron-700 italic md:text-h2">Home</span>
      <span className="sr-only">, home page</span>
    </Link>
  );
}

function DeliveryAreaLink({ area }: { area?: string }) {
  return (
    <Link
      href="/delivery-area"
      className="flex min-h-11 items-center gap-2 rounded-md px-2 text-left transition-colors duration-120 hover:bg-stone-100"
    >
      <MapPin className="size-5 shrink-0 text-green-700" strokeWidth={1.75} aria-hidden="true" />
      <span className="flex flex-col leading-tight">
        <span className="text-caption text-ink-600">Deliver to</span>
        <span className="flex items-center gap-0.5 text-body-sm font-medium text-ink-900">
          {area ?? "Choose your area"}
          <ChevronDown className="size-4" aria-hidden="true" />
        </span>
      </span>
    </Link>
  );
}

function SearchForm({ query }: { query?: string }) {
  return (
    <form action="/search" role="search" className="relative w-full">
      <label htmlFor="site-search" className="sr-only">
        Search products
      </label>
      <Search
        className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-ink-600"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <input
        id="site-search"
        name="q"
        type="search"
        defaultValue={query}
        placeholder="Search groceries and essentials"
        autoComplete="off"
        enterKeyHint="search"
        className="h-11 w-full rounded-md border border-stone-200 bg-stone-100 pr-4 pl-11 text-body text-ink-900 transition-colors duration-120 outline-none placeholder:text-ink-600 hover:border-stone-400 focus:border-green-600 focus:bg-white focus:outline-2 focus:outline-offset-0 focus:outline-green-600 focus:outline-solid"
      />
    </form>
  );
}

export function SiteHeader({ announcement, deliveryArea, cartCount, searchQuery }: SiteHeaderProps) {
  return (
    <>
      {announcement ? (
        <div className="bg-green-900 px-4 py-2 text-center text-caption font-medium text-green-50">
          {announcement}
        </div>
      ) : null}
      <header className="sticky top-0 z-10 border-b border-stone-200 bg-cream">
        <div className="mx-auto flex max-w-content flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 md:px-8 lg:flex-nowrap">
          <Wordmark />
          <div className="hidden lg:block">
            <DeliveryAreaLink area={deliveryArea} />
          </div>
          <div className="order-last w-full lg:order-none lg:flex-1">
            <SearchForm query={searchQuery} />
          </div>
          <nav aria-label="Account and cart" className="ml-auto flex items-center gap-1 lg:ml-0">
            <Link
              href="/account"
              aria-label="Your account"
              className="flex size-11 items-center justify-center rounded-md text-ink-900 transition-colors duration-120 hover:bg-stone-100"
            >
              <UserRound className="size-6" strokeWidth={1.5} aria-hidden="true" />
            </Link>
            <CartLink count={cartCount} />
          </nav>
        </div>
        <div className="border-t border-stone-200 px-2 lg:hidden">
          <DeliveryAreaLink area={deliveryArea} />
        </div>
      </header>
    </>
  );
}
