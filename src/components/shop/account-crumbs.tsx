import Link from "next/link";

/** "Account / Section / Item" trail for account pages. The last part is the current page. */
export function AccountCrumbs({ trail }: { trail: { href?: string; label: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-body-sm text-ink-600">
      <ol className="flex flex-wrap items-center">
        {[{ href: "/account", label: "Account" }, ...trail].map((c, i, all) => (
          <li key={c.label} className="flex items-center">
            {c.href && i < all.length - 1 ? (
              <Link href={c.href} className="inline-flex min-h-11 items-center hover:underline">
                {c.label}
              </Link>
            ) : (
              <span aria-current="page">{c.label}</span>
            )}
            {i < all.length - 1 ? (
              <span aria-hidden="true" className="px-1.5">
                /
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </nav>
  );
}
