import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { TicketList } from "@/components/staff/ticket-desk";

export const metadata: Metadata = { title: "Support requests", robots: { index: false } };

export default function SupportRequestsPage({ searchParams }: PageProps<"/support">) {
  return (
    <>
      <h1 className="text-h2 font-semibold">Support requests</h1>
      <p className="mt-1 text-body-sm text-ink-600">
        Most urgent first, then oldest. Replies reach the customer by SMS.
      </p>
      <Suspense fallback={<PageSkeleton />}>
        <TicketList surface="support" searchParams={searchParams} />
      </Suspense>
    </>
  );
}
