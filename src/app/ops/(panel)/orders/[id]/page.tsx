import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { type OrderStatusName, STATUS_LABEL } from "@/components/shop/order-status";
import { OrderStatusChip } from "@/components/shop/order-status-chip";
import {
  AssignRider,
  DecideOnBehalf,
  LineTools,
  OrderMoves,
  RefundActions,
  RefundForm,
} from "@/components/staff/ops-order-actions";
import { RefreshButton } from "@/components/staff/refresh-button";
import { formatDateTime, formatDay, formatWindow } from "@/lib/dhaka-time";
import { formatPaisa } from "@/lib/money";
import { cn } from "@/lib/utils";
import { can } from "@/server/auth/authorize";
import { isAppError } from "@/server/http/errors";
import { getOpsOrder } from "@/server/modules/orders/ops-orders.query";
import { getOpsTracking } from "@/server/modules/delivery/tracking.service";
import { listRefunds } from "@/server/modules/refunds/refunds.service";
import { requireStaff } from "@/server/web/staff-context";

const LINE_STATUS: Record<string, string> = {
  pending: "Waiting for store",
  allocated: "With store",
  available: "Available",
  price_changed: "Price changed",
  not_found: "Not found",
  substituted: "Replaced",
  picked: "Picked",
  removed: "Left out",
};

function Card({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-lg border border-stone-200 bg-white p-4 md:p-5", className)}>
      <h2 className="text-body font-semibold">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

async function Detail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { db, principal } = await requireStaff("ops");
  let o: Awaited<ReturnType<typeof getOpsOrder>>;
  try {
    o = await getOpsOrder(db, principal, id);
  } catch (err) {
    if (isAppError(err) && err.code === "not_found") notFound();
    throw err;
  }
  const refunds = o.can.createRefund ? (await listRefunds(db, principal, { orderId: o.id })).items : [];
  const refunded = refunds
    .filter((r) => !["rejected", "failed"].includes(r.status))
    .reduce((s, r) => s + r.amountPaisa, 0);
  const canApprove = can(principal, "refund:approve");
  const status = o.status as OrderStatusName;
  const tracking = ["picked_up", "out_for_delivery"].includes(status) ? await getOpsTracking(db, o.id) : null;
  // Prepaid: what was received minus what is already refunded, also after a payment timeout
  // (money that arrived late) and after delivery when the final total came out lower.
  const prepaid = o.paidOnlinePaisa > 0;
  const refundable = prepaid
    ? ["delivered", "cancelled", "returned", "refund_pending", "payment_failed"].includes(status)
      ? o.paidOnlinePaisa - refunded
      : 0
    : ["delivered", "cancelled", "returned", "refund_pending"].includes(status)
      ? o.grandTotalPaisa - refunded
      : 0;
  const overpaidPaisa =
    prepaid && status === "delivered" ? o.paidOnlinePaisa - o.grandTotalPaisa - refunded : 0;

  return (
    <>
      <p className="text-body-sm text-ink-600">
        <Link href="/ops" className="hover:underline">
          Orders
        </Link>{" "}
        / {o.orderNo}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-3">
        <h1 className="text-h2 font-semibold tabular-nums">{o.orderNo}</h1>
        <OrderStatusChip staff status={status} />
        <span className="text-body-sm text-ink-600">
          {o.zone.nameEn} ·{" "}
          {o.deliveryType === "asap"
            ? "ASAP"
            : o.slotStartsAt && o.slotEndsAt
              ? `${formatDay(o.slotStartsAt)}, ${formatWindow(o.slotStartsAt, o.slotEndsAt)}`
              : ""}
        </span>
        <div className="ml-auto">
          <RefreshButton />
        </div>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_380px] lg:items-start">
        <div className="space-y-4">
          <Card title="Next step">
            <OrderMoves orderId={o.id} version={o.version} moves={o.nextMoves as OrderStatusName[]} />
            {o.can.assignRider ? (
              <div className="mt-4 border-t border-stone-200 pt-4">
                <AssignRider orderId={o.id} zoneId={o.zone.id} />
              </div>
            ) : null}
          </Card>

          <Card title={`Items (${o.lines.length})`}>
            <ul className="divide-y divide-stone-200">
              {o.lines.map((l) => {
                const open = l.substitutions.filter((s) => s.status === "proposed");
                const editable =
                  o.can.pickLines &&
                  !["removed", "substituted", "picked"].includes(l.fulfilmentStatus) &&
                  open.length === 0;
                return (
                  <li key={l.id} className="py-3">
                    <div className="flex flex-wrap justify-between gap-2">
                      <div>
                        <p className="text-body font-medium">{l.name}</p>
                        <p className="text-body-sm text-ink-600">
                          {l.variantLabel} · {l.quantity} × {formatPaisa(l.unitPricePaisa)}
                          {l.storeName ? ` · ${l.storeName}` : ""}
                          {l.finalWeightG ? ` · weighed ${l.finalWeightG} g` : ""}
                        </p>
                        <p className="text-caption text-ink-600">
                          If missing: {l.substitutionPreference.replace(/_/g, " ")}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-body tabular-nums">{formatPaisa(l.lineTotalPaisa)}</p>
                        <p
                          className={cn(
                            "text-caption",
                            ["not_found", "price_changed"].includes(l.fulfilmentStatus)
                              ? "text-danger-600"
                              : "text-ink-600",
                          )}
                        >
                          {LINE_STATUS[l.fulfilmentStatus] ?? l.fulfilmentStatus}
                        </p>
                      </div>
                    </div>
                    {l.substitutions.map((s) => (
                      <div key={s.id} className="mt-2 rounded-md bg-stone-100 p-3 text-body-sm">
                        <p>
                          {s.replacementName
                            ? `Replacement: ${s.replacementName} (${s.replacementLabel}) × ${s.replacementQuantity}`
                            : `New price: ${formatPaisa(s.replacementUnitPricePaisa ?? 0)} each`}{" "}
                          · {s.priceDiffPaisa >= 0 ? "+" : "−"}
                          {formatPaisa(Math.abs(s.priceDiffPaisa))} ·{" "}
                          <span className="font-medium">{s.status}</span>
                          {s.status === "proposed" && s.expiresAt
                            ? ` until ${formatDateTime(s.expiresAt)}`
                            : ""}
                        </p>
                        {s.status === "proposed" && o.can.decideSubstitutions ? (
                          <DecideOnBehalf substitutionId={s.id} />
                        ) : null}
                      </div>
                    ))}
                    {editable ? (
                      <LineTools itemId={l.id} zoneCode={o.zone.code} quantity={l.quantity} />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card title="History">
            <ol className="space-y-1.5">
              {o.timeline.map((t, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-2 text-body-sm">
                  <span>
                    {STATUS_LABEL[t.status as OrderStatusName] ?? t.status}
                    {t.reason ? <span className="text-ink-600"> · {t.reason}</span> : null}
                  </span>
                  <span className="text-ink-600 tabular-nums">{formatDateTime(t.at)}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Customer">
            {o.customer ? (
              <div className="space-y-1 text-body-sm">
                <p className="font-medium">{o.customer.name}</p>
                <p>
                  <a href={`tel:${o.customer.phone}`} className="text-green-800 tabular-nums hover:underline">
                    {o.customer.phone}
                  </a>
                </p>
                <p className="text-ink-600">{o.customer.address}</p>
                {o.customer.note ? <p className="text-ink-600">Rider note: {o.customer.note}</p> : null}
              </div>
            ) : (
              <p className="text-body-sm text-ink-600">Contact details are hidden for your role.</p>
            )}
            {o.customerNote ? <p className="mt-2 text-body-sm">Order note: {o.customerNote}</p> : null}
          </Card>

          <Card title="Stores">
            {o.sourcing.length === 0 ? (
              <p className="text-body-sm text-ink-600">Not sent to stores yet.</p>
            ) : (
              <ul className="space-y-1 text-body-sm">
                {o.sourcing.map((s) => (
                  <li key={s.id} className="flex justify-between gap-2">
                    <span>{s.storeName}</span>
                    <span className="text-ink-600">
                      {s.status}
                      {s.bagCount ? ` · ${s.bagCount} bags` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Rider">
            {o.assignments.length === 0 ? (
              <p className="text-body-sm text-ink-600">No rider yet.</p>
            ) : (
              <ul className="space-y-1 text-body-sm">
                {o.assignments.map((a) => (
                  <li key={a.id}>
                    {a.riderName ?? "Rider"} · attempt {a.attemptNo} · {a.status.replace(/_/g, " ")}
                    {a.failureNote ? <span className="block text-ink-600">{a.failureNote}</span> : null}
                  </li>
                ))}
              </ul>
            )}
            {tracking ? (
              <p className="mt-2 text-body-sm text-ink-600">
                {tracking.live ? "Live" : "Last seen"} {Math.round(tracking.ageSeconds / 60)} min ago
                {tracking.distanceM !== null
                  ? ` · ${(tracking.distanceM / 1000).toFixed(1)} km from the address`
                  : ""}{" "}
                ·{" "}
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${tracking.lat},${tracking.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-green-800 underline"
                >
                  Open in Maps
                </a>
              </p>
            ) : null}
          </Card>

          <Card title="Payment">
            <dl className="space-y-1 text-body-sm">
              <div className="flex justify-between">
                <dt className="text-ink-600">Items</dt>
                <dd className="tabular-nums">{formatPaisa(o.subtotalPaisa)}</dd>
              </div>
              {o.discountPaisa > 0 ? (
                <div className="flex justify-between">
                  <dt className="text-ink-600">Discount</dt>
                  <dd className="tabular-nums">−{formatPaisa(o.discountPaisa)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between">
                <dt className="text-ink-600">Delivery</dt>
                <dd className="tabular-nums">{formatPaisa(o.deliveryFeePaisa)}</dd>
              </div>
              {o.smallOrderFeePaisa > 0 ? (
                <div className="flex justify-between">
                  <dt className="text-ink-600">Small order fee</dt>
                  <dd className="tabular-nums">{formatPaisa(o.smallOrderFeePaisa)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-stone-200 pt-2 font-semibold">
                <dt>Total ({o.paymentMethod.toUpperCase()})</dt>
                <dd className="tabular-nums">{formatPaisa(o.grandTotalPaisa)}</dd>
              </div>
            </dl>
            {o.payments
              .filter((p) => p.provider !== "cod")
              .map((p) => (
                <p key={p.id} className="mt-3 text-body-sm text-ink-600">
                  Online payment: {p.status}
                  {p.trxId ? ` · trx ${p.trxId}` : ""} · {formatPaisa(p.amountPaisa)}
                  {p.failureReason ? ` · ${p.failureReason}` : ""}
                </p>
              ))}
            {overpaidPaisa > 0 ? (
              <p role="status" className="mt-2 text-body-sm font-medium text-danger-600">
                Paid {formatPaisa(overpaidPaisa)} more than the final total: refund the difference.
              </p>
            ) : null}
            {prepaid && status === "payment_failed" ? (
              <p role="status" className="mt-2 text-body-sm font-medium text-danger-600">
                Money arrived after this order closed: refund it in full.
              </p>
            ) : null}
          </Card>

          {o.can.createRefund ? (
            <Card title="Refunds">
              {refunds.length > 0 ? (
                <ul className="mb-3 space-y-3">
                  {refunds.map((r) => (
                    <li key={r.id} className="text-body-sm">
                      <p>
                        {formatPaisa(r.amountPaisa)} · {r.status}
                        {r.requiresApproval && r.status === "requested" ? " · needs manager approval" : ""}
                      </p>
                      <p className="text-ink-600">{r.reason}</p>
                      <RefundActions
                        refundId={r.id}
                        status={r.status}
                        canApprove={canApprove && r.requestedBy !== principal.userId}
                        provider={r.provider}
                      />
                    </li>
                  ))}
                </ul>
              ) : null}
              {refundable > 0 ? (
                <RefundForm orderId={o.id} maxPaisa={refundable} />
              ) : (
                <p className="text-body-sm text-ink-600">
                  Refunds open after delivery or cancellation, up to what was paid.
                </p>
              )}
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}

export default function OpsOrderPage(props: PageProps<"/ops/orders/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Detail params={props.params} />
    </Suspense>
  );
}
