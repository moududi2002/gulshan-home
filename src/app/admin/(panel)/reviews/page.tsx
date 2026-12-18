import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { Stars } from "@/components/shop/stars";
import { ReviewActions } from "@/components/staff/review-actions";
import { formatDateTime } from "@/lib/dhaka-time";
import { cn } from "@/lib/utils";
import { can } from "@/server/auth/authorize";
import { listReviewsForModeration } from "@/server/modules/reviews/reviews.service";
import { param } from "@/server/web/page-params";
import { requireStaff } from "@/server/web/staff-context";

export const metadata: Metadata = { title: "Reviews", robots: { index: false } };

const TABS = [
  ["pending", "Waiting"],
  ["published", "Published"],
  ["hidden", "Hidden"],
] as const;

async function Reviews({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const { db, principal } = await requireStaff("admin");
  if (!can(principal, "review:moderate"))
    return <p className="mt-4 text-body text-ink-600">Your role cannot moderate reviews.</p>;
  const status = TABS.find(([s]) => s === param(sp.status))?.[0] ?? "pending";
  const { items } = await listReviewsForModeration(db, principal, status);
  return (
    <>
      <nav aria-label="Filter by status" className="mt-4 flex gap-2">
        {TABS.map(([s, label]) => (
          <Link
            key={s}
            href={s === "pending" ? "/admin/reviews" : `/admin/reviews?status=${s}`}
            aria-current={s === status ? "true" : undefined}
            className={cn(
              "flex min-h-11 items-center rounded-full border px-3 text-body-sm",
              s === status
                ? "border-green-700 bg-green-700 text-white"
                : "border-stone-200 bg-white hover:border-green-300",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
      {items.length === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-stone-400 bg-white p-8 text-center text-ink-600">
          No reviews here.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
          {items.map((r) => (
            <li key={r.id} className="space-y-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-body">
                  <Link href={`/p/${r.productSlug}`} className="font-medium text-green-800 hover:underline">
                    {r.productName}
                  </Link>{" "}
                  <Stars value={r.rating} className="ml-1 align-middle" />
                </p>
                <span className="text-body-sm text-ink-600">
                  {r.author} · {formatDateTime(r.updatedAt)}
                </span>
              </div>
              {r.title ? <p className="text-body font-medium">{r.title}</p> : null}
              {r.body ? <p className="text-body whitespace-pre-line">{r.body}</p> : null}
              <ReviewActions id={r.id} status={r.status} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function ReviewsPage({ searchParams }: PageProps<"/admin/reviews">) {
  return (
    <>
      <h1 className="text-h2 font-semibold">Reviews</h1>
      <p className="mt-1 text-body-sm text-ink-600">
        Only customers who received the product can review it. Nothing is shown until you publish it.
      </p>
      <Suspense fallback={<PageSkeleton />}>
        <Reviews searchParams={searchParams} />
      </Suspense>
    </>
  );
}
