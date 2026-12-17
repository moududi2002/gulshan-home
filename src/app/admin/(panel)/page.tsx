import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { RefreshButton } from "@/components/staff/refresh-button";
import { formatPaisa } from "@/lib/money";
import { getAdminOverview, LOW_STOCK_UNITS } from "@/server/modules/reports/overview.query";
import { requireStaff } from "@/server/web/staff-context";

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white p-4">
      <p className="text-body-sm text-ink-600">{label}</p>
      <p className="mt-1 text-h2 font-semibold tabular-nums">{value}</p>
      {note ? <p className="mt-1 text-caption text-ink-600">{note}</p> : null}
    </div>
  );
}

async function Overview() {
  const { db, principal } = await requireStaff("admin");
  const o = await getAdminOverview(db, principal);
  return (
    <>
      <h2 className="mt-6 text-body font-semibold">Today (Dhaka time)</h2>
      <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Orders placed" value={String(o.today.orders)} />
        <Stat label="Delivered" value={String(o.today.delivered)} />
        <Stat
          label="Delivered value"
          value={formatPaisa(o.today.deliveredPaisa)}
          note="Orders placed today and delivered"
        />
        <Stat label="Cancelled" value={String(o.today.cancelled)} />
      </div>
      <h2 className="mt-8 text-body font-semibold">Right now</h2>
      <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Open orders" value={String(o.openOrders)} />
        <Stat label="Active deliveries" value={String(o.activeDeliveries)} />
        <Stat label="Refunds to approve" value={String(o.refundsAwaitingApproval)} />
        <Stat
          label="Low stock offers"
          value={String(o.lowStockOffers)}
          note={`${LOW_STOCK_UNITS} or fewer free units`}
        />
        <Stat label="Customers" value={String(o.customers)} />
        <Stat label="Products on sale" value={String(o.activeProducts)} />
      </div>
      <p className="mt-6 text-body-sm text-ink-600">
        Order handling is in the{" "}
        <Link href="/ops" className="font-medium text-green-800 underline">
          operations panel
        </Link>{" "}
        (separate sign-in).
      </p>
    </>
  );
}

export default function AdminHome() {
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-h2 font-semibold">Overview</h1>
        <RefreshButton />
      </div>
      <Suspense fallback={<PageSkeleton />}>
        <Overview />
      </Suspense>
    </>
  );
}
