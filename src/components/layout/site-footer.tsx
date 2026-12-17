import Link from "next/link";

const COLUMNS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: "Shop",
    links: [
      { label: "All products", href: "/shop" },
      { label: "Offers", href: "/offers" },
      { label: "Delivery areas", href: "/delivery-area" },
    ],
  },
  {
    title: "Help",
    links: [
      { label: "Track an order", href: "/account/orders" },
      { label: "FAQ", href: "/faq" },
      { label: "Contact us", href: "/contact" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About Gulshan Home", href: "/about" },
      { label: "Privacy policy", href: "/privacy" },
      { label: "Terms and conditions", href: "/terms" },
    ],
  },
];

export type SiteFooterProps = {
  /** Areas currently served, from service-zone settings. */
  areas: string[];
  /** Operating hours label from business settings, e.g. "8 am – 10 pm". */
  hours: string;
};

export function SiteFooter({ areas, hours }: SiteFooterProps) {
  return (
    <footer className="bg-green-900 text-green-50">
      <div className="mx-auto grid max-w-content gap-10 px-4 py-12 md:grid-cols-5 md:px-8 md:py-16">
        <div className="md:col-span-2">
          <p className="font-display text-h2 font-semibold">
            Gulshan <span className="font-medium text-saffron-500 italic">Home</span>
          </p>
          <p className="mt-3 max-w-xs text-body-sm text-green-100">
            Groceries and daily essentials from local shops, delivered in {areas.join(", ")}.
          </p>
          <p className="mt-4 text-body-sm text-green-100">
            Open every day, <span className="tabular-nums">{hours}</span>
          </p>
        </div>
        {COLUMNS.map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <h2 className="text-caption font-semibold tracking-wide text-green-300 uppercase">
              {column.title}
            </h2>
            <ul className="mt-4 flex flex-col gap-2.5">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-body-sm text-green-50 underline-offset-4 hover:underline"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-green-800">
        <p className="mx-auto max-w-content px-4 py-5 text-caption text-green-300 md:px-8">
          © Gulshan Home, Dhaka
        </p>
      </div>
    </footer>
  );
}
