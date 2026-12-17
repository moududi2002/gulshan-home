import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import type { OrderStatusName } from "@/components/shop/order-status";
import { OrderStatusChip } from "@/components/shop/order-status-chip";
import { Pagination } from "@/components/shop/pagination";
import { RefreshButton } from "@/components/staff/refresh-button";
import { formatDay, formatTime, formatWindow } from "@/lib/dhaka-time";
import { formatPaisa } from "@/lib/money";
import { cn } from "@/lib/utils";
import { orderStatus } from "@/server/db/schema";
import { listOpsOrders } from "@/server/modules/orders/ops-orders.query";
import { pageParam, param } from "@/server/web/page-params";
import { requireStaff } from "@/server/web/staff-context";

const FILTERS: { status?: OrderStatusName; label: string }[] = [
  { label: "All" },
  { status: "placed", label: "New" },
  { status: "confirmed", label: "Confirmed" },
  { status: "sourcing", label: "Sourcing" },
  { status: "awaiting_customer_approval", label: "Waiting for customer" },
  { status: "availability_confirmed", label: "Ready to pack" },
  { status: "packed", label: "Needs rider" },
  { status: "out_for_delivery", label: "On the way" },
  { status: "delivery_failed", label: "Failed delivery" },
  { status: "delivered", label: "Delivered" },
  { status: "cancelled", label: "Cancelled" },
];

async function Board({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const raw = param(sp.status);
  const status = orderStatus.enumValues.find((s) => s === raw);
  const page = pageParam(sp.page);
  const { db, principal } = await requireStaff("ops");
  const res = await listOpsOrders(db, principal, { status, page, limit: 50 });
  return (
    <>
      <nav aria-label="Filter by status" className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => {
          const on = f.status === status;
          return (
            <Link
              key={f.label}
              href={f.status ? `/ops?status=${f.status}` : "/ops"}
              aria-current={on ? "true" : undefined}
              className={cn(
                "flex min-h-9 shrink-0 items-center rounded-full border px-3 text-body-sm",
                on
                  ? "border-green-700 bg-green-700 text-white"
                  : "border-stone-200 bg-white hover:border-green-300",
              )}
            >
              {f.label}
            </Link>
          );
        })}
      </nav>
      <p className="mt-3 text-body-sm text-ink-600">{res.total} orders</p>
      {res.items.length === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-stone-400 bg-white p-8 text-center text-body text-ink-600">
          No orders here right now.
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-lg border border-stone-200 bg-white">
          <table className="w-full min-w-[760px] text-left text-body-sm">
            <thead className="border-b border-stone-200 bg-stone-100 text-caption text-ink-600">
              <tr>
                <th className="px-4 py-2 font-medium">Order</th>
                <th className="px-4 py-2 font-medium">Area</th>
                <th className="px-4 py-2 font-medium">Delivery</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 text-right font-medium">Items</th>
                <th className="px-4 py-2 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {res.items.map((o) => (
                <tr key={o.id} className="hover:bg-green-50">
                  <td className="px-4 py-3">
                    <Link
                      href={`/ops/orders/${o.id}`}
                      className="font-medium text-green-800 tabular-nums hover:underline"
                    >
                      {o.orderNo}
                    </Link>
                    <span className="block text-caption text-ink-600">Placed {formatTime(o.placedAt)}</span>
                  </td>
                  <td className="px-4 py-3">{o.zoneCode.replace(/_/g, " ")}</td>
                  <td className="px-4 py-3 tabular-nums">
                    {o.deliveryType === "asap"
                      ? "ASAP"
                      : o.slotStartsAt && o.slotEndsAt
                        ? `${formatDay(o.slotStartsAt)}, ${formatWindow(o.slotStartsAt, o.slotEndsAt)}`
                        : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <OrderStatusChip staff status={o.status as OrderStatusName} />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{o.itemCount}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatPaisa(o.grandTotalPaisa)}
                    <span className="block text-caption text-ink-600">{o.paymentMethod.toUpperCase()}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination
        page={page}
        total={res.total}
        limit={res.limit}
        href={(p) => `/ops?${status ? `status=${status}&` : ""}page=${p}`}
      />
    </>
  );
}

export default function OpsBoard(props: PageProps<"/ops">) {
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-h2 font-semibold">Orders</h1>
        <RefreshButton />
      </div>
      <Suspense fallback={<PageSkeleton />}>
        <Board searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
