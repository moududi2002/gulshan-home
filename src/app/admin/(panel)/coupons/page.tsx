import { asc, eq } from "drizzle-orm";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { CouponCreateForm, CouponToggle } from "@/components/staff/coupon-forms";
import { formatDateTime } from "@/lib/dhaka-time";
import { formatPaisa } from "@/lib/money";
import { can } from "@/server/auth/authorize";
import { serviceZones } from "@/server/db/schema";
import { listCoupons } from "@/server/modules/coupons/coupons.service";
import { requireStaff } from "@/server/web/staff-context";

function valueText(c: {
  type: string;
  amountPaisa: number | null;
  percentBps: number | null;
  maxDiscountPaisa: number | null;
}) {
  if (c.type === "flat") return `${formatPaisa(c.amountPaisa ?? 0)} off`;
  if (c.type === "percent")
    return `${(c.percentBps ?? 0) / 100}% off${c.maxDiscountPaisa ? `, up to ${formatPaisa(c.maxDiscountPaisa)}` : ""}`;
  return "Free delivery";
}

async function Coupons() {
  const { db, principal } = await requireStaff("admin");
  if (!can(principal, "promotion:write"))
    return <p className="mt-4 text-ink-600">Your role cannot manage coupons.</p>;
  const [{ items }, zones] = await Promise.all([
    listCoupons(db, principal, {}),
    db
      .select({ code: serviceZones.code, nameEn: serviceZones.nameEn })
      .from(serviceZones)
      .where(eq(serviceZones.isActive, true))
      .orderBy(asc(serviceZones.sortOrder)),
  ]);
  const now = new Date().getTime();
  return (
    <>
      <div className="mt-4">
        <CouponCreateForm zones={zones} />
      </div>
      {items.length === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-stone-400 bg-white p-8 text-center text-ink-600">
          No coupons yet.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-stone-200 bg-white">
          <table className="w-full min-w-[820px] text-left text-body-sm">
            <thead className="border-b border-stone-200 bg-stone-100 text-caption text-ink-600">
              <tr>
                <th className="px-4 py-2 font-medium">Code</th>
                <th className="px-4 py-2 font-medium">Offer</th>
                <th className="px-4 py-2 font-medium">Valid</th>
                <th className="px-4 py-2 font-medium">Areas</th>
                <th className="px-4 py-2 text-right font-medium">Used</th>
                <th className="px-4 py-2 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {items.map((c) => {
                const live = c.isActive && c.startsAt.getTime() <= now && c.endsAt.getTime() > now;
                return (
                  <tr key={c.id}>
                    <td className="px-4 py-3 font-medium">
                      {c.code}
                      {c.description ? (
                        <span className="block font-normal text-ink-600">{c.description}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      {valueText(c)}
                      {c.minOrderPaisa ? (
                        <span className="block text-ink-600">Min {formatPaisa(c.minOrderPaisa)}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatDateTime(c.startsAt)}
                      <span className="block text-ink-600">to {formatDateTime(c.endsAt)}</span>
                    </td>
                    <td className="px-4 py-3">
                      {c.zones.length ? c.zones.join(", ").replace(/_/g, " ") : "All"}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {c.used}
                      {c.usageLimitTotal ? ` / ${c.usageLimitTotal}` : ""}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="mr-2 text-ink-600">
                        {live ? "Live" : c.isActive ? "Scheduled or ended" : "Paused"}
                      </span>
                      <CouponToggle id={c.id} active={c.isActive} />
                      <span className="mt-2 block">
                        <CouponToggle id={c.id} active={c.showOnOffers} field="showOnOffers" />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function CouponsPage() {
  return (
    <>
      <h1 className="text-h2 font-semibold">Coupons</h1>
      <p className="mt-1 text-body-sm text-ink-600">
        Codes are checked again at checkout. Value and limits are fixed once created; you can pause or end a
        coupon.
      </p>
      <Suspense fallback={<PageSkeleton />}>
        <Coupons />
      </Suspense>
    </>
  );
}
