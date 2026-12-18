import { AlertCircle, CheckCircle2, Clock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { Container } from "@/components/shop/container";
import { CancelOrderButton, PayNowButton, SubstitutionDecision } from "@/components/shop/order-actions";
import {
  customerCanCancel,
  type OrderStatusName,
  STATUS_LABEL,
  TRACK_STEPS,
  trackStep,
} from "@/components/shop/order-status";
import { LiveTracking } from "@/components/shop/live-tracking";
import { OrderStatusChip } from "@/components/shop/order-status-chip";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { formatDateTime, formatDay, formatWindow } from "@/lib/dhaka-time";
import { formatPaisa } from "@/lib/money";
import { cn } from "@/lib/utils";
import { isAppError } from "@/server/http/errors";
import { getMyDeliveryCode, getMyOrder } from "@/server/modules/orders/orders.query";
import { listOrderSubstitutions } from "@/server/modules/sourcing/substitution.service";
import { mapConfig } from "@/server/web/map-config";
import { param } from "@/server/web/page-params";
import { getShopContext } from "@/server/web/shop-context";

export const metadata: Metadata = { title: "Order details", robots: { index: false } };

const LINE_NOTE: Record<string, string> = {
  not_found: "Not available, left out",
  removed: "Left out",
  substituted: "Replaced",
  price_changed: "Price changed, waiting for you",
};

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={cn(
        "flex justify-between gap-4",
        strong ? "text-body font-semibold" : "text-body-sm text-ink-600",
      )}
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

async function OrderContent({ params, searchParams }: PageProps<"/account/orders/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const justPlaced = param(sp.placed) === "1";
  // Set by our own return URL after asking PayStation; only decides which note to show.
  const paymentNote = param(sp.payment);
  const { db, userId } = await getShopContext();
  if (!userId) redirect(`/login?next=/account/orders/${encodeURIComponent(id)}`);
  if (!z.uuid().safeParse(id).success) notFound();

  let order: Awaited<ReturnType<typeof getMyOrder>>;
  let subs: Awaited<ReturnType<typeof listOrderSubstitutions>>["items"];
  try {
    [order, { items: subs }] = await Promise.all([
      getMyOrder(db, userId, id),
      listOrderSubstitutions(db, userId, id),
    ]);
  } catch (err) {
    if (isAppError(err) && err.code === "not_found") notFound();
    throw err;
  }

  const status = order.status as OrderStatusName;
  const deliveryCode = await getMyDeliveryCode(db, userId, order.id, status);
  const step = trackStep(status);
  const pending = subs.filter((s) => s.status === "proposed" && s.requiresApproval);
  const a = order.address;

  return (
    <Container className="py-8">
      <p className="text-body-sm text-ink-600">
        <Link href="/account/orders" className="hover:underline">
          My orders
        </Link>{" "}
        / {order.orderNo}
      </p>

      {status === "pending_payment" && order.paymentMethod === "paystation" ? (
        <div
          role="status"
          className="mt-4 flex flex-wrap items-start gap-3 rounded-lg border border-saffron-500 bg-saffron-100 p-4"
        >
          {paymentNote === "failed" || paymentNote === "start_failed" ? (
            <AlertCircle className="mt-0.5 size-5 text-danger-600" aria-hidden />
          ) : (
            <Clock className="mt-0.5 size-5 text-ink-900" aria-hidden />
          )}
          <div className="min-w-0 flex-1 basis-56">
            <p className="text-body font-medium">
              {paymentNote === "failed"
                ? "The payment did not go through."
                : paymentNote === "start_failed"
                  ? "We could not open the payment page."
                  : paymentNote === "pending"
                    ? "We are still waiting for the payment to be confirmed."
                    : "Your order is waiting for payment."}
            </p>
            <p className="text-body-sm text-ink-600">
              Pay {formatPaisa(order.grandTotalPaisa)} to place it. Unpaid orders are released after a short
              while. If you have already paid, this page updates once PayStation confirms it.
            </p>
          </div>
          <PayNowButton
            orderId={order.id}
            label={paymentNote === "failed" || paymentNote === "start_failed" ? "Try again" : "Pay now"}
          />
        </div>
      ) : null}

      {paymentNote === "paid" && status !== "pending_payment" ? (
        <div
          role="status"
          className="mt-4 flex items-start gap-3 rounded-lg border border-green-300 bg-green-50 p-4"
        >
          <CheckCircle2 className="mt-0.5 size-5 text-green-700" aria-hidden />
          <div>
            <p className="text-body font-medium">Payment received. Your order is placed.</p>
            <p className="text-body-sm text-ink-600">
              If an item is missing or weighs less, we refund the difference to you.
            </p>
          </div>
        </div>
      ) : null}

      {justPlaced && status !== "pending_payment" ? (
        <div
          role="status"
          className="mt-4 flex items-start gap-3 rounded-lg border border-green-300 bg-green-50 p-4"
        >
          <CheckCircle2 className="mt-0.5 size-5 text-green-700" aria-hidden />
          <div>
            <p className="text-body font-medium">Thank you, your order is placed.</p>
            <p className="text-body-sm text-ink-600">
              We&apos;ll start shopping from local stores soon. If something is unavailable, we&apos;ll ask
              you here before changing your order.
            </p>
          </div>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-h1 font-semibold tabular-nums">Order {order.orderNo}</h1>
        <OrderStatusChip status={status} />
      </div>
      <p className="mt-1 text-body-sm text-ink-600">Placed {formatDateTime(order.placedAt)}</p>

      {deliveryCode ? (
        <div className="mt-4 flex flex-wrap items-center gap-4 rounded-lg border border-green-300 bg-white p-4">
          <p className="text-body-sm text-ink-600">
            Give this code to the rider when your order arrives.
            <span className="block">Don&apos;t share it before you have your bags.</span>
          </p>
          <p className="ml-auto font-display text-h1 font-semibold tracking-[0.3em] text-green-800 tabular-nums">
            {deliveryCode}
          </p>
        </div>
      ) : null}

      {status === "out_for_delivery" ? (
        <section aria-label="Live tracking" className="mt-4 rounded-lg border border-stone-200 bg-white p-4">
          <LiveTracking orderId={order.id} map={mapConfig()} />
        </section>
      ) : null}

      {step >= 0 ? (
        <ol aria-label="Order progress" className="mt-6 grid grid-cols-6 gap-1">
          {TRACK_STEPS.map((s, i) => (
            <li key={s.label} aria-current={i === step ? "step" : undefined} className="flex flex-col gap-2">
              <span
                className={cn(
                  "h-1.5 rounded-full transition-colors duration-320",
                  i <= step ? "bg-green-700" : "bg-stone-200",
                )}
              />
              <span
                className={cn(
                  "text-caption",
                  i === step ? "font-semibold text-ink-900" : i < step ? "text-ink-900" : "text-ink-600",
                )}
              >
                {s.label}
                {i < step ? <span className="sr-only"> (done)</span> : null}
              </span>
            </li>
          ))}
        </ol>
      ) : null}

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_360px] lg:items-start">
        <div className="space-y-6">
          {pending.length > 0 ? (
            <section
              aria-labelledby="approve"
              className="rounded-lg border border-saffron-500 bg-saffron-100 p-5"
            >
              <h2 id="approve" className="text-h3 font-semibold">
                Your answer is needed
              </h2>
              <p className="mt-1 text-body-sm text-ink-600">
                Some items are not available as ordered. Choose what we should do.
              </p>
              <ul className="mt-4 space-y-3">
                {pending.map((s) => (
                  <SubstitutionDecision
                    key={s.id}
                    s={{
                      id: s.id,
                      originalName: s.originalName,
                      originalLabel: s.originalLabel,
                      originalQuantity: s.originalQuantity,
                      replacementName: s.replacementName,
                      replacementLabel: s.replacementLabel,
                      replacementQuantity: s.replacementQuantity,
                      replacementUnitPricePaisa: s.replacementUnitPricePaisa,
                      priceDiffPaisa: s.priceDiffPaisa,
                      expiresAt: s.expiresAt ? new Date(s.expiresAt).toISOString() : null,
                    }}
                  />
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="items" className="rounded-lg border border-stone-200 bg-white p-5">
            <h2 id="items" className="text-h3 font-semibold">
              Items
            </h2>
            <ul className="mt-3 divide-y divide-stone-200">
              {order.items.map((l) => (
                <li key={l.id} className="flex justify-between gap-4 py-3">
                  <div>
                    <p
                      className={cn(
                        "text-body",
                        ["not_found", "removed", "substituted"].includes(l.fulfilmentStatus) &&
                          "text-ink-600 line-through",
                      )}
                    >
                      {l.name}
                    </p>
                    <p className="text-body-sm text-ink-600">
                      {l.variantLabel} · {l.quantity} × {formatPaisa(l.unitPricePaisa)}
                      {LINE_NOTE[l.fulfilmentStatus] ? ` · ${LINE_NOTE[l.fulfilmentStatus]}` : ""}
                    </p>
                  </div>
                  <span className="text-body tabular-nums">{formatPaisa(l.lineTotalPaisa)}</span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="history" className="rounded-lg border border-stone-200 bg-white p-5">
            <h2 id="history" className="text-h3 font-semibold">
              History
            </h2>
            <ol className="mt-3 space-y-2">
              {order.timeline.map((t, i) => (
                <li key={i} className="flex justify-between gap-4 text-body-sm">
                  <span>{STATUS_LABEL[t.status as OrderStatusName] ?? t.status}</span>
                  <span className="text-ink-600 tabular-nums">{formatDateTime(t.at)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-6">
          <section aria-labelledby="delivery" className="rounded-lg border border-stone-200 bg-white p-5">
            <h2 id="delivery" className="text-h3 font-semibold">
              Delivery
            </h2>
            <p className="mt-2 text-body-sm">
              {order.deliveryType === "asap"
                ? "As soon as possible"
                : order.slotStartsAt && order.slotEndsAt
                  ? `${formatDay(order.slotStartsAt)}, ${formatWindow(order.slotStartsAt, order.slotEndsAt)}`
                  : "Scheduled"}
            </p>
            <p className="mt-2 text-body-sm text-ink-600">
              {a.recipientName}, {[a.house, a.road, a.flat && `Flat ${a.flat}`].filter(Boolean).join(", ")},{" "}
              {order.zone.nameEn}
            </p>
            <p className="text-body-sm text-ink-600 tabular-nums">{a.recipientPhone}</p>
          </section>

          <section aria-labelledby="payment" className="rounded-lg border border-stone-200 bg-white p-5">
            <h2 id="payment" className="text-h3 font-semibold">
              Payment
            </h2>
            <dl className="mt-3 space-y-2">
              <Row label="Items" value={formatPaisa(order.subtotalPaisa)} />
              {order.discountPaisa > 0 ? (
                <Row label="Discount" value={`−${formatPaisa(order.discountPaisa)}`} />
              ) : null}
              <Row
                label="Delivery"
                value={order.deliveryFeePaisa > 0 ? formatPaisa(order.deliveryFeePaisa) : "Free"}
              />
              {order.smallOrderFeePaisa > 0 ? (
                <Row label="Small order fee" value={formatPaisa(order.smallOrderFeePaisa)} />
              ) : null}
              {order.vatPaisa > 0 ? <Row label="VAT" value={formatPaisa(order.vatPaisa)} /> : null}
              {order.roundingPaisa !== 0 ? (
                <Row
                  label="Cash rounding"
                  value={`${order.roundingPaisa < 0 ? "−" : ""}${formatPaisa(Math.abs(order.roundingPaisa))}`}
                />
              ) : null}
              <div className="border-t border-stone-200 pt-3">
                <Row strong label="Total" value={formatPaisa(order.grandTotalPaisa)} />
              </div>
            </dl>
            <p className="mt-3 text-body-sm text-ink-600">
              {order.paymentMethod === "cod"
                ? "Cash on delivery"
                : order.paymentMethod === "paystation"
                  ? "Online payment (PayStation)"
                  : order.paymentMethod}
            </p>
          </section>

          {customerCanCancel(status) ? <CancelOrderButton orderId={order.id} /> : null}
        </aside>
      </div>
    </Container>
  );
}

export default function OrderPage(props: PageProps<"/account/orders/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OrderContent {...props} />
    </Suspense>
  );
}
