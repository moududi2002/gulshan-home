import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { RefundActions } from "@/components/staff/ops-order-actions";
import { formatDateTime } from "@/lib/dhaka-time";
import { formatPaisa } from "@/lib/money";
import { can } from "@/server/auth/authorize";
import { listRefunds } from "@/server/modules/refunds/refunds.service";
import { requireStaff } from "@/server/web/staff-context";

async function Refunds() {
  const { db, principal } = await requireStaff("ops");
  if (!can(principal, "refund:create"))
    return <p className="mt-4 text-body text-ink-600">Your role does not handle refunds.</p>;
  const { items } = await listRefunds(db, principal, {});
  const canApprove = can(principal, "refund:approve");
  if (items.length === 0)
    return (
      <p className="mt-6 rounded-lg border border-dashed border-stone-400 bg-white p-8 text-center text-ink-600">
        No refunds yet. Start one from an order.
      </p>
    );
  return (
    <ul className="mt-4 divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
      {items.map((r) => (
        <li key={r.id} className="space-y-2 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-body">
              <Link href={`/ops/orders/${r.orderId}`} className="font-medium text-green-800 hover:underline">
                {r.orderNo}
              </Link>{" "}
              · {formatPaisa(r.amountPaisa)} · {r.provider.toUpperCase()}
            </p>
            <span className="text-body-sm text-ink-600">
              {r.status}
              {r.requiresApproval && r.status === "requested" ? " · needs manager approval" : ""} ·{" "}
              {formatDateTime(r.createdAt)}
            </span>
          </div>
          <p className="text-body-sm text-ink-600">{r.reason}</p>
          <RefundActions
            refundId={r.id}
            status={r.status}
            canApprove={canApprove && r.requestedBy !== principal.userId}
            provider={r.provider}
          />
        </li>
      ))}
    </ul>
  );
}

export default function RefundsPage() {
  return (
    <>
      <h1 className="text-h2 font-semibold">Refunds</h1>
      <p className="mt-1 text-body-sm text-ink-600">
        Large refunds need a manager who did not request them. Cash refunds are marked paid with a receipt
        reference.
      </p>
      <Suspense fallback={<PageSkeleton />}>
        <Refunds />
      </Suspense>
    </>
  );
}
