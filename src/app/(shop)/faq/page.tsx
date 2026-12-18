import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { ContentPage, ContentSection } from "@/components/shop/content-page";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { formatPaisa } from "@/lib/money";
import { getDb } from "@/server/db/client";
import { getHelpFacts, type HelpFacts, sameForAll, type ZoneFacts } from "@/server/web/help-info";
import { joinAnd } from "@/server/web/site-info";

export const metadata: Metadata = {
  title: "Frequently asked questions",
  description:
    "Delivery areas and times, fees, missing items and substitutes, payment, cancelling and refunds.",
};

/** One question. Native <details> works without JavaScript and with keyboards and screen readers. */
function Q({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="group rounded-lg border border-stone-200 bg-white open:shadow-card">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 text-body font-medium text-ink-900 [&::-webkit-details-marker]:hidden">
        {q}
        <span
          aria-hidden="true"
          className="text-h3 text-green-700 transition-transform duration-200 group-open:rotate-45"
        >
          +
        </span>
      </summary>
      <div className="space-y-3 border-t border-stone-200 px-4 py-3 text-body text-ink-900">{children}</div>
    </details>
  );
}

function feeSentence(z: ZoneFacts) {
  const parts = [`Delivery costs ${formatPaisa(z.deliveryFeePaisa)}`];
  if (z.freeDeliveryFromPaisa != null)
    parts.push(`and is free when your items come to ${formatPaisa(z.freeDeliveryFromPaisa)} or more`);
  let s = parts.join(" ") + ".";
  if (z.smallOrderBelowPaisa != null && z.smallOrderFeePaisa > 0)
    s += ` Orders under ${formatPaisa(z.smallOrderBelowPaisa)} have a ${formatPaisa(z.smallOrderFeePaisa)} small-order fee, even when delivery is free.`;
  if (z.minOrderPaisa > 0) s += ` The smallest order we can take is ${formatPaisa(z.minOrderPaisa)}.`;
  return s;
}

function Fees({ f }: { f: HelpFacts }) {
  if (f.zones.length === 0) return <p>Fees are shown in your cart once you choose your area.</p>;
  const uniform = (
    [
      "deliveryFeePaisa",
      "freeDeliveryFromPaisa",
      "smallOrderFeePaisa",
      "smallOrderBelowPaisa",
      "minOrderPaisa",
    ] as const
  ).every((k) => sameForAll(f.zones, (z) => z[k]));
  if (uniform)
    return (
      <p>
        {feeSentence(f.zones[0])} This is the same in {joinAnd(f.areas)}.
      </p>
    );
  return (
    <ul>
      {f.zones.map((z) => (
        <li key={z.name}>
          <span className="font-medium">{z.name}:</span> {feeSentence(z)}
        </li>
      ))}
    </ul>
  );
}

function codLimit(f: HelpFacts) {
  const limits = f.zones.map((z) => z.codMaxPaisa).filter((v): v is number => v != null);
  if (limits.length === 0) return null;
  const same = limits.every((v) => v === limits[0]);
  return same ? formatPaisa(limits[0]) : null;
}

async function FaqContent() {
  await connection();
  const f = await getHelpFacts(getDb());
  const name = f.business.tradeName;
  const cod = codLimit(f);
  return (
    <ContentPage
      title="Questions and answers"
      intro={
        <p>
          Can&apos;t find your answer?{" "}
          <Link href="/contact" className="font-medium text-green-700 underline underline-offset-4">
            Contact us
          </Link>
          .
        </p>
      }
    >
      <ContentSection id="delivery" title="Delivery">
        <div className="space-y-2">
          <Q q="Where do you deliver?">
            <p>
              {joinAnd(f.areas)}. Choose your area on the <Link href="/delivery-area">delivery area</Link>{" "}
              page: prices, stock and delivery times depend on it.
            </p>
          </Q>
          <Q q="When can I get my order?">
            <p>
              Every day, {f.hoursLabel}. Pick a {f.slotMinutes}-minute window up to {f.bookingDaysAhead}{" "}
              {f.bookingDaysAhead === 1 ? "day" : "days"} ahead
              {f.asapEnabled
                ? `, or "as soon as possible" (usually about ${f.asapTargetMinutes} minutes) when riders are free`
                : ""}
              .
            </p>
          </Q>
          <Q q="How much is delivery?">
            <Fees f={f} />
            <p>Your cart always shows the exact fees before you order, and they never go up afterwards.</p>
          </Q>
          <Q q="How do I know the order reached me?">
            <p>
              When your order is on the way, your order page shows a 4-digit code. Give it to the rider at the
              door. Don&apos;t share it before you have your bags.
            </p>
          </Q>
          <Q q="Can I see where the rider is?">
            <p>
              Yes. While your order is on the way, your order page shows how far the rider is. The
              rider&apos;s location is shared only during the delivery and deleted {f.trackingRetentionDays}{" "}
              days later.
            </p>
          </Q>
        </div>
      </ContentSection>

      <ContentSection id="items" title="Missing items and substitutes">
        <div className="space-y-2">
          <Q q="What if an item is not available?">
            <p>For each item you choose what we should do if it is missing:</p>
            <ul>
              <li>
                <span className="font-medium">Best match:</span> we pick a similar item. If it costs more than{" "}
                {f.bestMatchMaxPriceIncreasePct}% extra, we ask you first.
              </li>
              <li>
                <span className="font-medium">Call me:</span> we always ask you before replacing it.
              </li>
              <li>
                <span className="font-medium">Don&apos;t substitute:</span> we leave it out and your total
                goes down.
              </li>
            </ul>
            <p>
              When we ask, you answer on your order page. If you don&apos;t answer within{" "}
              {f.approvalTimeoutMinutes} minutes, we leave the item out rather than charge you more.
            </p>
          </Q>
          <Q q="Why can the final amount be lower than at checkout?">
            <p>
              Items sold by weight are charged by their real weight, and missing items come off your bill.
              Fees never rise after you order
              {f.onlineOffered ? ", and an online payment is never topped up" : ""}.
            </p>
          </Q>
        </div>
      </ContentSection>

      <ContentSection id="payment" title="Payment">
        <div className="space-y-2">
          <Q q="How can I pay?">
            <ul>
              {f.codOffered ? (
                <li>
                  Cash on delivery: pay the rider the final, approved amount
                  {cod ? ` (for orders up to ${cod})` : ""}.
                </li>
              ) : null}
              {f.onlineOffered ? <li>Online payment through PayStation, when you place the order.</li> : null}
            </ul>
            <p>The checkout page shows the ways to pay that are open for your order.</p>
          </Q>
          <Q q="Is online payment safe?">
            <p>
              Card and mobile-wallet details are entered on the payment provider&apos;s page, not on {name}.
              We confirm every payment with the provider before we start on your order.
            </p>
          </Q>
        </div>
      </ContentSection>

      <ContentSection id="cancel" title="Cancelling and refunds">
        <div className="space-y-2">
          <Q q="Can I cancel my order?">
            <p>
              Yes, from your order page, until we start shopping for it. After that,{" "}
              <Link href="/contact">contact us</Link> and we&apos;ll do what we can.
            </p>
          </Q>
          <Q q="How do refunds work?">
            <p>
              Refunds go back the way you paid. Our team checks each refund before the money is sent
              {f.refundApprovalAbovePaisa != null
                ? `, and a manager approves any refund above ${formatPaisa(f.refundApprovalAbovePaisa)}`
                : ""}
              . You get a message when it is done.
            </p>
          </Q>
        </div>
      </ContentSection>

      <ContentSection id="account" title="Your account">
        <div className="space-y-2">
          <Q q="Do I need a password?">
            <p>
              No. You sign in with your mobile number and a one-time code sent by SMS. You can browse and fill
              your cart without signing in.
            </p>
          </Q>
          <Q q="What do you do with my details?">
            <p>
              We use them to deliver your orders and keep you updated. Read the{" "}
              <Link href="/privacy">privacy policy</Link>.
            </p>
          </Q>
        </div>
      </ContentSection>
    </ContentPage>
  );
}

export default function FaqPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <FaqContent />
    </Suspense>
  );
}
