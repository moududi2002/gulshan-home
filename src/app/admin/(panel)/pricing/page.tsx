import { asc, eq } from "drizzle-orm";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { ZonePricingForm } from "@/components/staff/zone-pricing-form";
import { formatDateTime } from "@/lib/dhaka-time";
import { formatPaisa } from "@/lib/money";
import { can, requirePermission } from "@/server/auth/authorize";
import { serviceZones, zonePricingRules } from "@/server/db/schema";
import { getRefundPolicyAt, getRiderPayRuleAt } from "@/server/modules/finance/config.service";
import { requireStaff } from "@/server/web/staff-context";

const money = (p: number | null) => (p == null ? "Off" : formatPaisa(p));

async function Pricing() {
  const { db, principal } = await requireStaff("admin");
  requirePermission(principal, "finance_config:read");
  const canWrite = can(principal, "finance_config:write");
  const now = new Date();
  const [zones, rules, refund, riderPay] = await Promise.all([
    db
      .select()
      .from(serviceZones)
      .where(eq(serviceZones.isActive, true))
      .orderBy(asc(serviceZones.sortOrder)),
    db.select().from(zonePricingRules).orderBy(asc(zonePricingRules.effectiveFrom)),
    getRefundPolicyAt(db, now),
    getRiderPayRuleAt(db, null, now),
  ]);
  const isCurrent = (r: { effectiveFrom: Date; effectiveTo: Date | null }) =>
    r.effectiveFrom <= now && (!r.effectiveTo || r.effectiveTo > now);

  return (
    <div className="mt-4 space-y-4">
      {!canWrite ? (
        <p className="rounded-md bg-saffron-100 px-4 py-3 text-body-sm">
          Only a Super Admin can change fees and limits. You can see the current values and their history.
        </p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-3">
        {zones.map((z) => {
          const versions = rules.filter((r) => r.zoneId === z.id);
          const cur = versions.find(isCurrent);
          const upcoming = versions.filter((r) => r.effectiveFrom > now);
          return (
            <section key={z.id} className="rounded-lg border border-stone-200 bg-white p-5">
              <h2 className="text-h3 font-semibold">{z.nameEn}</h2>
              {cur ? (
                <>
                  <dl className="mt-3 space-y-1.5 text-body-sm">
                    {[
                      ["Delivery fee", formatPaisa(cur.deliveryFeePaisa)],
                      ["Free delivery from", money(cur.freeDeliveryMinSubtotalPaisa)],
                      [
                        "Small order fee",
                        `${formatPaisa(cur.smallOrderFeePaisa)} below ${money(cur.smallOrderBelowSubtotalPaisa)}`,
                      ],
                      ["Minimum order", formatPaisa(cur.minOrderSubtotalPaisa)],
                      ["Cash on delivery up to", money(cur.codMaxOrderTotalPaisa)],
                    ].map(([k, val]) => (
                      <div key={k} className="flex justify-between gap-3">
                        <dt className="text-ink-600">{k}</dt>
                        <dd className="tabular-nums">{val}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-3 text-caption text-ink-600">
                    Since {formatDateTime(cur.effectiveFrom)} · {cur.reason}
                  </p>
                  {canWrite ? (
                    <div className="mt-3">
                      <ZonePricingForm zoneId={z.id} current={cur} />
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="mt-3 text-body-sm text-danger-600">
                  No pricing set: checkout is closed in this area.
                </p>
              )}
              {upcoming.length > 0 ? (
                <ul className="mt-3 space-y-1 border-t border-stone-200 pt-3 text-caption text-ink-600">
                  {upcoming.map((u) => (
                    <li key={u.id}>
                      From {formatDateTime(u.effectiveFrom)}: delivery {formatPaisa(u.deliveryFeePaisa)} ·{" "}
                      {u.reason}
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="mt-2 text-caption text-ink-600">
                {versions.length} {versions.length === 1 ? "version" : "versions"} in history
              </p>
            </section>
          );
        })}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-lg border border-stone-200 bg-white p-5 text-body-sm">
          <h2 className="text-h3 font-semibold">Refund approval</h2>
          <p className="mt-2">
            Refunds above{" "}
            <span className="font-semibold tabular-nums">
              {refund ? formatPaisa(refund.approvalThresholdPaisa) : "—"}
            </span>{" "}
            need an operations manager who did not request them.
          </p>
        </section>
        <section className="rounded-lg border border-stone-200 bg-white p-5 text-body-sm">
          <h2 className="text-h3 font-semibold">Rider pay (all areas)</h2>
          {riderPay ? (
            <p className="mt-2">
              {formatPaisa(riderPay.basePerDeliveryPaisa)} per completed delivery, plus{" "}
              {formatPaisa(riderPay.distanceRatePerKmPaisa)}/km after {riderPay.distanceIncludedM / 1000} km.
            </p>
          ) : (
            <p className="mt-2 text-danger-600">No rider pay rule set.</p>
          )}
        </section>
      </div>
    </div>
  );
}

export default function PricingPage() {
  return (
    <>
      <h1 className="text-h2 font-semibold">Fees and limits</h1>
      <p className="mt-1 text-body-sm text-ink-600">
        Every change is a new dated version. Placed orders keep their prices.
      </p>
      <Suspense fallback={<PageSkeleton />}>
        <Pricing />
      </Suspense>
    </>
  );
}
