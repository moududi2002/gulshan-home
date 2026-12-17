import type { Metadata } from "next";
import { CircleCheck, Clock, ShoppingBasket, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PriceTag } from "@/components/ui/price-tag";
import { Skeleton } from "@/components/ui/skeleton";
import { formatPaisa } from "@/lib/money";
import { ProductDemo } from "./product-demo";

export const metadata: Metadata = {
  title: "Design system",
  robots: { index: false, follow: false },
};

const COLORS = [
  { name: "brand / green-700", className: "bg-green-700" },
  { name: "green-800", className: "bg-green-800" },
  { name: "green-600", className: "bg-green-600" },
  { name: "green-100", className: "bg-green-100" },
  { name: "green-50", className: "bg-green-50" },
  { name: "saffron-500", className: "bg-saffron-500" },
  { name: "saffron-100", className: "bg-saffron-100" },
  { name: "cream", className: "bg-cream" },
  { name: "stone-100", className: "bg-stone-100" },
  { name: "stone-200", className: "bg-stone-200" },
  { name: "ink-600", className: "bg-ink-600" },
  { name: "ink-900", className: "bg-ink-900" },
];

const TYPE_SCALE = [
  { token: "display", className: "font-display text-display font-semibold" },
  { token: "h1", className: "text-h1 font-semibold" },
  { token: "h2", className: "text-h2 font-semibold" },
  { token: "h3", className: "text-h3 font-semibold" },
  { token: "body", className: "text-body" },
  { token: "body-sm", className: "text-body-sm" },
  { token: "caption", className: "text-caption font-medium" },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8 border-t border-stone-200 pt-8">
      <h2 className="text-h2 font-semibold">{title}</h2>
      <div className="mt-6">{children}</div>
    </section>
  );
}

/** Internal page for reviewing design tokens and base components. Not indexed. */
export default function StyleguidePage() {
  return (
    <main className="mx-auto w-full max-w-content px-4 py-12 md:px-8">
      <h1 className="font-display text-h1 font-semibold">Gulshan Home design system</h1>
      <p className="mt-2 text-body text-ink-600">Tokens and base components. Internal review page.</p>

      <Section title="Colour">
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {COLORS.map((c) => (
            <li key={c.name}>
              <div className={`h-16 rounded-md border border-stone-200 ${c.className}`} />
              <p className="mt-2 text-caption text-ink-600">{c.name}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Typography">
        <div className="space-y-3">
          {TYPE_SCALE.map((t) => (
            <p key={t.token} className={t.className}>
              {t.token} — Fresh vegetables from Gulshan 2
            </p>
          ))}
          <p lang="bn" className="text-body">
            বাংলা — গুলশান ২-এর দোকান থেকে তাজা সবজি
          </p>
          <p className="text-price font-semibold tabular-nums">
            {formatPaisa(8500)} · {formatPaisa(125000)} · {formatPaisa(1250)}
          </p>
        </div>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Add to cart</Button>
          <Button variant="secondary">View details</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="danger">Cancel order</Button>
          <Button loading>Placing order</Button>
          <Button disabled>Out of stock</Button>
          <Button size="sm">Small</Button>
          <Button size="lg">Large</Button>
        </div>
      </Section>

      <Section title="Badges">
        <div className="flex flex-wrap gap-2">
          <Badge tone="warning">
            <Clock aria-hidden="true" /> Pending payment
          </Badge>
          <Badge tone="info">
            <ShoppingBasket aria-hidden="true" /> Sourcing
          </Badge>
          <Badge tone="success">
            <CircleCheck aria-hidden="true" /> Delivered
          </Badge>
          <Badge tone="danger">
            <XCircle aria-hidden="true" /> Cancelled
          </Badge>
          <Badge tone="offer">10% off</Badge>
          <Badge>500 g</Badge>
        </div>
      </Section>

      <Section title="Inputs">
        <div className="grid max-w-3xl gap-6 sm:grid-cols-2">
          <Input label="Full name" placeholder="Your name" autoComplete="name" />
          <Input
            label="Mobile number"
            prefix="+880"
            inputMode="numeric"
            placeholder="1XXX-XXXXXX"
            hint="We send a one-time code to this number."
          />
          <Input label="House / road" defaultValue="Road 11" error="Please add your house number." />
          <Input label="Delivery area" defaultValue="Gulshan 2" readOnly />
          <Input label="Coupon" disabled placeholder="Not available" />
          <Input label="Cash change needed" prefix="৳" inputMode="numeric" placeholder="0" />
        </div>
      </Section>

      <Section title="Prices">
        <div className="flex flex-col gap-3">
          <PriceTag price={8500} />
          <PriceTag price={25500} compareAt={30000} />
          <PriceTag price={12000} perUnit="kg" />
          <PriceTag price={125050} />
        </div>
      </Section>

      <Section title="Loading skeleton">
        <div className="grid max-w-md grid-cols-2 gap-4">
          {[0, 1].map((i) => (
            <div key={i} className="rounded-lg border border-stone-200 bg-white p-3">
              <Skeleton className="aspect-square w-full rounded-md" />
              <Skeleton className="mt-3 h-4 w-3/4" />
              <Skeleton className="mt-2 h-4 w-1/3" />
            </div>
          ))}
        </div>
      </Section>
      <Section title="Header and product cards">
        <ProductDemo />
      </Section>
    </main>
  );
}
