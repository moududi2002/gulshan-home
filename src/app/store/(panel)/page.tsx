import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { RefreshButton } from "@/components/staff/refresh-button";
import { MarkReady, PickLine, RequestAnswer } from "@/components/staff/store-actions";
import { formatDay, formatTime } from "@/lib/dhaka-time";
import { cn } from "@/lib/utils";
import { listStoreRequests } from "@/server/modules/sourcing/sourcing.service";
import { requireStaff } from "@/server/web/staff-context";

const REQ_STATUS: Record<string, string> = {
  pending: "New",
  accepted: "Picking",
  preparing: "Picking",
  ready: "Ready for rider",
  picked_up: "Collected by rider",
  rejected: "Turned down",
  cancelled: "Cancelled",
};
const LINE_STATUS: Record<string, string> = {
  picked: "Picked",
  not_found: "Not available",
  removed: "Removed",
  substituted: "Replaced",
};

async function Queue() {
  const { db, principal } = await requireStaff("store");
  const { items } = await listStoreRequests(db, principal);
  const open = items.filter((r) => !["rejected", "cancelled", "picked_up"].includes(r.status));
  if (open.length === 0)
    return (
      <p className="mt-6 rounded-lg border border-dashed border-stone-400 bg-white p-8 text-center text-body text-ink-600">
        No orders to pick right now.
      </p>
    );
  return (
    <ul className="mt-4 space-y-4">
      {open.map((r) => {
        const picking = ["accepted", "preparing"].includes(r.status);
        const allDone = r.lines.every(
          (l) => l.fulfilmentStatus !== "allocated" && l.fulfilmentStatus !== "pending",
        );
        return (
          <li key={r.id} className="rounded-lg border border-stone-200 bg-white p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-h3 font-semibold tabular-nums">{r.orderNo}</h2>
              <span
                className={cn(
                  "rounded-full px-2.5 py-1 text-caption font-medium",
                  r.status === "pending" ? "bg-saffron-100 text-saffron-700" : "bg-green-50 text-green-800",
                )}
              >
                {REQ_STATUS[r.status] ?? r.status}
              </span>
            </div>
            <p className="text-body-sm text-ink-600">
              {r.deliveryType === "asap"
                ? "ASAP delivery"
                : r.slotStartsAt
                  ? `Delivery ${formatDay(r.slotStartsAt)}, ${formatTime(r.slotStartsAt)}`
                  : ""}
              {r.slaDueAt ? ` · answer by ${formatTime(r.slaDueAt)}` : ""}
            </p>
            <ul className="mt-3 divide-y divide-stone-200">
              {r.lines.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-body font-medium">
                      {l.quantity} × {l.name}
                    </p>
                    <p className="text-body-sm text-ink-600">
                      {l.variantLabel} · SKU {l.sku}
                      {l.finalWeightG ? ` · ${l.finalWeightG} g` : ""}
                    </p>
                  </div>
                  {picking && l.fulfilmentStatus === "allocated" ? (
                    <PickLine itemId={l.id} weighed={l.soldBy === "weight"} estimatedG={l.estimatedWeightG} />
                  ) : (
                    <span className="text-body-sm text-ink-600">{LINE_STATUS[l.fulfilmentStatus] ?? ""}</span>
                  )}
                </li>
              ))}
            </ul>
            <div className="mt-3 border-t border-stone-200 pt-3">
              {r.status === "pending" ? <RequestAnswer id={r.id} /> : null}
              {picking && allDone ? <MarkReady id={r.id} /> : null}
              {picking && !allDone ? (
                <p className="text-body-sm text-ink-600">Mark every item to finish.</p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default function StorePage() {
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-h2 font-semibold">Pick list</h1>
        <RefreshButton />
      </div>
      <p className="mt-1 text-body-sm text-ink-600">
        Soonest delivery first. Customer details are not shown to stores.
      </p>
      <Suspense fallback={<PageSkeleton />}>
        <Queue />
      </Suspense>
    </>
  );
}
