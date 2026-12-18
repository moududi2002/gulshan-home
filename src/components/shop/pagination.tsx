import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

/** Previous / next links with "Page 2 of 5". Keeps the other query parameters. */
export function Pagination({
  page,
  total,
  limit,
  href,
}: {
  page: number;
  total: number;
  limit: number;
  href: (page: number) => string;
}) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  const linkClass =
    "flex min-h-11 items-center gap-1 rounded-md border border-stone-200 bg-white px-4 text-body-sm font-medium hover:border-green-300";
  return (
    <nav aria-label="Pages" className="mt-8 flex items-center justify-between gap-4">
      {page > 1 ? (
        <Link href={href(page - 1)} className={linkClass} rel="prev">
          <ChevronLeft className="size-4" aria-hidden="true" /> Previous
        </Link>
      ) : (
        <span />
      )}
      <p className="text-body-sm text-ink-600 tabular-nums">
        Page {page} of {pages}
      </p>
      {page < pages ? (
        <Link href={href(page + 1)} className={linkClass} rel="next">
          Next <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
