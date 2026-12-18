import Link from "next/link";
import { formatDay } from "@/lib/dhaka-time";
import type { Database } from "@/server/db/client";
import { deliveredOrderFor, myReview, productReviews } from "@/server/modules/reviews/reviews.service";
import { ReviewForm } from "./review-form";
import { Stars } from "./stars";

/** Ratings and reviews on a product page, plus the form for customers who received it. */
export async function ProductReviews({
  db,
  productId,
  slug,
  userId,
}: {
  db: Database;
  productId: string;
  slug: string;
  userId: string | null;
}) {
  const [data, mine, canReview] = await Promise.all([
    productReviews(db, productId),
    userId ? myReview(db, userId, productId) : null,
    userId ? deliveredOrderFor(db, userId, productId).then(Boolean) : false,
  ]);
  return (
    <section aria-labelledby="reviews" className="mt-12 border-t border-stone-200 pt-8">
      <div className="flex flex-wrap items-baseline gap-3">
        <h2 id="reviews" className="text-h2 font-semibold">
          Reviews
        </h2>
        {data.average !== null ? (
          <p className="flex items-center gap-2 text-body text-ink-600">
            <Stars value={data.average} />
            <span className="tabular-nums">
              {data.average.toFixed(1)} · {data.count} {data.count === 1 ? "review" : "reviews"}
            </span>
          </p>
        ) : null}
      </div>

      <div className="mt-4 grid gap-8 md:grid-cols-[1fr_360px]">
        <div>
          {data.items.length === 0 ? (
            <p className="text-body text-ink-600">No reviews yet.</p>
          ) : (
            <ul className="space-y-5">
              {data.items.map((r) => (
                <li key={r.id} className="border-b border-stone-200 pb-5 last:border-0">
                  <Stars value={r.rating} />
                  {r.title ? <p className="mt-1 text-body font-medium">{r.title}</p> : null}
                  {r.body ? (
                    <p className="mt-1 text-body whitespace-pre-line text-ink-900">{r.body}</p>
                  ) : null}
                  <p className="mt-1 text-caption text-ink-600">
                    {r.author} · bought from us · {formatDay(r.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          {!userId ? (
            <p className="text-body-sm text-ink-600">
              Bought this from us?{" "}
              <Link
                href={`/login?next=${encodeURIComponent(`/p/${slug}`)}`}
                className="font-medium text-green-700 underline"
              >
                Sign in to review it
              </Link>
              .
            </p>
          ) : canReview || mine ? (
            <ReviewForm productId={productId} existing={mine} />
          ) : (
            <p className="text-body-sm text-ink-600">
              You can review this product once we have delivered it to you.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
