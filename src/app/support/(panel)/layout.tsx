import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { StaffShell } from "@/components/staff/staff-shell";

export const metadata: Metadata = { robots: { index: false } };

export default function PanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <StaffShell surface="support">{children}</StaffShell>
    </Suspense>
  );
}
