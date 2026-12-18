import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { ReconcileCod } from "@/components/staff/ops-order-actions";
import { formatDateTime } from "@/lib/dhaka-time";
import { formatPaisa } from "@/lib/money";
import { can } from "@/server/auth/authorize";
import { listCodCollections } from "@/server/modules/delivery/delivery.service";
import { requireStaff } from "@/server/web/staff-context";

async function Collections() {
  const { db, principal } = await requireStaff("ops");
  if (!can(principal, "cod:reconcile"))
    return <p className="mt-4 text-body text-ink-600">Only operations managers check riders&apos; cash.</p>;
  const { items } = await listCodCollections(db, principal);
  const open = items.filter((c) => c.status === "collected");
  const byRider = new Map<string, number>();
  for (const c of open)
    byRider.set(c.riderName ?? "Rider", (byRider.get(c.riderName ?? "Rider") ?? 0) + c.collectedPaisa);
  return (
    <>
      {byRider.size > 0 ? (
        <ul className="mt-4 flex flex-wrap gap-3">
          {[...byRider].map(([name, sum]) => (
            <li key={name} className="rounded-lg border border-stone-200 bg-white px-4 py-3 text-body-sm">
              {name} holds <span className="font-semibold tabular-nums">{formatPaisa(sum)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {items.length === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-stone-400 bg-white p-8 text-center text-ink-600">
          No cash collected yet.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
          {items.map((c) => (
            <li key={c.id} className="space-y-2 p-4">
              <div className="flex flex-wrap justify-between gap-2 text-body-sm">
                <span>
                  <span className="font-medium tabular-nums">{c.orderNo}</span> · {c.riderName ?? "Rider"} ·
                  collected {formatPaisa(c.collectedPaisa)} of {formatPaisa(c.expectedPaisa)}
                </span>
                <span className="text-ink-600">
                  {c.status} · {formatDateTime(c.collectedAt)}
                </span>
              </div>
              {c.discrepancyReason ? (
                <p className="text-body-sm text-danger-600">{c.discrepancyReason}</p>
              ) : null}
              {c.status === "collected" ? <ReconcileCod id={c.id} /> : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function CodPage() {
  return (
    <>
      <h1 className="text-h2 font-semibold">Cash collected</h1>
      <p className="mt-1 text-body-sm text-ink-600">
        Cash riders collected on delivery, to be handed in and checked.
      </p>
      <Suspense fallback={<PageSkeleton />}>
        <Collections />
      </Suspense>
    </>
  );
}
