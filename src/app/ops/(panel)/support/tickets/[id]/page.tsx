import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { TicketDetail } from "@/components/staff/ticket-desk";

export const metadata: Metadata = { title: "Support request", robots: { index: false } };

export default function SupportTicketPage({ params }: PageProps<"/ops/support/tickets/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TicketDetail surface="ops" params={params} />
    </Suspense>
  );
}
