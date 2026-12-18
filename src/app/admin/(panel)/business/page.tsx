import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { BusinessForm } from "@/components/staff/business-form";
import { can } from "@/server/auth/authorize";
import { getBusinessProfile } from "@/server/modules/settings/settings.service";
import { requireStaff } from "@/server/web/staff-context";

export const metadata: Metadata = { title: "Business details", robots: { index: false } };

async function Business() {
  const { db, principal } = await requireStaff("admin");
  if (!can(principal, "settings:write"))
    return <p className="mt-4 text-body text-ink-600">Your role cannot change business settings.</p>;
  const profile = await getBusinessProfile(db);
  return (
    <div className="mt-4 rounded-lg border border-stone-200 bg-white p-5">
      <BusinessForm current={profile} />
    </div>
  );
}

export default function BusinessPage() {
  return (
    <>
      <h1 className="text-h2 font-semibold">Business details</h1>
      <p className="mt-1 max-w-3xl text-body-sm text-ink-600">
        Shown on{" "}
        <Link href="/contact" className="underline">
          Contact
        </Link>
        , About, Privacy and Terms. Leave a field empty until you have the real value: the site leaves it out
        instead of guessing.
      </p>
      <Suspense fallback={<PageSkeleton />}>
        <Business />
      </Suspense>
    </>
  );
}
