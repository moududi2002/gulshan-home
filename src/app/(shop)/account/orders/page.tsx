import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Container } from "@/components/shop/container";
import { EmptyState } from "@/components/shop/empty-state";
import type { OrderStatusName } from "@/components/shop/order-status";
import { OrderStatusChip } from "@/components/shop/order-status-chip";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { formatDateTime } from "@/lib/dhaka-time";
import { formatPaisa } from "@/lib/money";
import { listMyOrders } from "@/server/modules/orders/orders.query";
import { getShopContext } from "@/server/web/shop-context";

export const metadata: Metadata = { title: "My orders", robots: { index: false } };

async function OrdersContent() {
  const { db, userId } = await getShopContext();
  if (!userId) redirect("/login?next=/account/orders");
  const { items } = await listMyOrders(db, userId, { limit: 50 });
  return (
    <Container className="py-8">
      <p className="text-body-sm text-ink-600">
        <Link href="/account" className="hover:underline">
          Account
        </Link>{" "}
        / My orders
      </p>
      <h1 className="mt-1 font-display text-h1 font-semibold">My orders</h1>
      <div className="mt-6">
        {items.length === 0 ? (
          <EmptyState
            title="No orders yet"
            body="When you place an order, you can follow it here from the shop to your door."
            action={{ href: "/shop", label: "Start shopping" }}
          />
        ) : (
          <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
            {items.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/account/orders/${o.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-green-50 md:p-5"
                >
                  <div>
                    <p className="text-body font-medium tabular-nums">{o.orderNo}</p>
                    <p className="text-body-sm text-ink-600">{formatDateTime(o.placedAt)}</p>
                  </div>
                  <div className="flex items-center gap-4">
                    <OrderStatusChip status={o.status as OrderStatusName} />
                    <span className="text-body font-semibold tabular-nums">
                      {formatPaisa(o.grandTotalPaisa)}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Container>
  );
}

export default function OrdersPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OrdersContent />
    </Suspense>
  );
}
