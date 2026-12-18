import { LifeBuoy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AccountCrumbs } from "@/components/shop/account-crumbs";
import { Container } from "@/components/shop/container";
import { EmptyState } from "@/components/shop/empty-state";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { TicketStatusBadge } from "@/components/shop/ticket-ui";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTime } from "@/lib/dhaka-time";
import { listMyTickets } from "@/server/modules/support/support.service";
import { getShopContext } from "@/server/web/shop-context";

export const metadata: Metadata = { title: "Support", robots: { index: false } };

async function SupportList() {
  const { db, userId } = await getShopContext();
  if (!userId) redirect("/login?next=/account/support");
  const tickets = await listMyTickets(db, userId);
  return (
    <Container className="py-8">
      <AccountCrumbs trail={[{ label: "Support" }]} />
      <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-h1 font-semibold">Support</h1>
        {tickets.length ? (
          <Link href="/contact" className={buttonVariants({ variant: "secondary" })}>
            New message
          </Link>
        ) : null}
      </div>
      <div className="mt-6">
        {tickets.length === 0 ? (
          <EmptyState
            icon={<LifeBuoy className="size-8" aria-hidden="true" />}
            title="No messages yet"
            body="If something is wrong with an order or you have a question, write to us and we will answer here."
            action={{ href: "/contact", label: "Contact us" }}
          />
        ) : (
          <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
            {tickets.map((t) => (
              <li key={t.id}>
                <Link
                  href={`/account/support/${t.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-green-50 md:p-5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-body font-medium">{t.subject}</p>
                    <p className="text-body-sm text-ink-600 tabular-nums">
                      {t.ticketNo}
                      {t.orderNo ? ` · order ${t.orderNo}` : ""} · updated {formatDateTime(t.updatedAt)}
                    </p>
                  </div>
                  <TicketStatusBadge status={t.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Container>
  );
}

export default function SupportPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SupportList />
    </Suspense>
  );
}
