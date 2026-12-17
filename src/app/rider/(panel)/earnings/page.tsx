import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { formatDateTime } from "@/lib/dhaka-time";
import { formatPaisa } from "@/lib/money";
import { listOwnEarnings } from "@/server/modules/delivery/delivery.service";
import { requireStaff } from "@/server/web/staff-context";

async function Earnings() {
  const { db, principal } = await requireStaff("rider");
  const { items, totals } = await listOwnEarnings(db, principal);
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <p className="text-caption text-ink-600">Not yet paid</p>
          <p className="text-h2 font-semibold tabular-nums">{formatPaisa(totals.unpaidPaisa)}</p>
        </div>
        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <p className="text-caption text-ink-600">Paid</p>
          <p className="text-h2 font-semibold tabular-nums">{formatPaisa(totals.paidPaisa)}</p>
        </div>
      </div>
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-stone-400 bg-white p-8 text-center text-ink-600">
          Earnings appear here after each completed delivery.
        </p>
      ) : (
        <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
          {items.map((e) => (
            <li key={e.id} className="flex justify-between gap-3 p-4 text-body-sm">
              <span>
                <span className="block font-medium tabular-nums">{e.orderNo}</span>
                <span className="block text-ink-600">
                  Base {formatPaisa(e.basePaisa)}
                  {e.distancePaisa ? ` + distance ${formatPaisa(e.distancePaisa)}` : ""}
                  {e.peakPaisa ? ` + peak ${formatPaisa(e.peakPaisa)}` : ""}
                  {e.bonusPaisa ? ` + bonus ${formatPaisa(e.bonusPaisa)}` : ""}
                </span>
                <span className="block text-ink-600">{formatDateTime(e.createdAt)}</span>
              </span>
              <span className="text-right">
                <span className="block font-semibold tabular-nums">{formatPaisa(e.totalPaisa)}</span>
                <span className="block text-caption text-ink-600">{e.status}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function EarningsPage() {
  return (
    <>
      <h1 className="mx-auto mb-4 max-w-lg text-h2 font-semibold">Earnings</h1>
      <Suspense fallback={<PageSkeleton />}>
        <Earnings />
      </Suspense>
    </>
  );
}
