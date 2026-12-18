import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { AccountCrumbs } from "@/components/shop/account-crumbs";
import { Container } from "@/components/shop/container";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { ReplyForm } from "@/components/shop/support-forms";
import { TicketStatusBadge, TicketThread } from "@/components/shop/ticket-ui";
import { isAppError } from "@/server/http/errors";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { TICKET_CATEGORIES, type TicketCategory } from "@/server/modules/support/support.schema";
import { getMyTicket } from "@/server/modules/support/support.service";
import { getShopContext } from "@/server/web/shop-context";

export const metadata: Metadata = { title: "Support request", robots: { index: false } };

async function TicketContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, userId } = await getShopContext();
  if (!userId) redirect(`/login?next=/account/support/${encodeURIComponent(id)}`);
  if (!idParam.safeParse(id).success) notFound();
  const data = await getMyTicket(db, userId, id).catch((e) => {
    if (isAppError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const { ticket: t, messages } = data;
  return (
    <Container className="max-w-3xl py-8">
      <AccountCrumbs trail={[{ href: "/account/support", label: "Support" }, { label: t.ticketNo }]} />
      <h1 className="mt-1 font-display text-h2 font-semibold">{t.subject}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-body-sm text-ink-600">
        <TicketStatusBadge status={t.status} />
        <span>{TICKET_CATEGORIES[t.category as TicketCategory] ?? t.category}</span>
        {t.orderId && t.orderNo ? (
          <Link
            href={`/account/orders/${t.orderId}`}
            className="inline-flex min-h-11 items-center text-green-700 underline"
          >
            Order {t.orderNo}
          </Link>
        ) : null}
      </div>
      <div className="mt-6">
        <TicketThread messages={messages} />
      </div>
      <div className="mt-8 rounded-lg border border-stone-200 bg-white p-5">
        {t.status === "closed" ? (
          <p className="text-body text-ink-600">
            This request is closed. If you need more help, please{" "}
            <Link href="/contact" className="text-green-700 underline">
              send a new message
            </Link>
            .
          </p>
        ) : (
          <ReplyForm endpoint={`/api/v1/me/support/${t.id}/messages`} />
        )}
      </div>
    </Container>
  );
}

export default function TicketPage({ params }: PageProps<"/account/support/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TicketContent params={params} />
    </Suspense>
  );
}
