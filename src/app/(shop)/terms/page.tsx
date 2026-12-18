import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { BusinessLines, updatedOn } from "@/components/shop/business-lines";
import { ContentPage, ContentSection } from "@/components/shop/content-page";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { getDb } from "@/server/db/client";
import { getHelpFacts } from "@/server/web/help-info";
import { joinAnd } from "@/server/web/site-info";

export const metadata: Metadata = {
  title: "Terms and conditions",
  description:
    "The terms for ordering from Gulshan Home: orders, prices, substitutes, payment, delivery and refunds.",
};

/* Plain-language terms that match how the service works today (fees, limits and times come from settings). */
async function TermsContent() {
  await connection();
  const f = await getHelpFacts(getDb());
  const b = f.business;
  const name = b.tradeName;
  return (
    <ContentPage
      title="Terms and conditions"
      meta={updatedOn(b)}
      intro={
        <p>
          By placing an order with {name} you agree to these terms. Please read them with our{" "}
          <Link href="/privacy" className="font-medium text-green-700 underline underline-offset-4">
            privacy policy
          </Link>
          .
        </p>
      }
    >
      <ContentSection id="service" title="The service">
        <p>
          {name} buys groceries and household items for you from local stores and delivers them in{" "}
          {joinAnd(f.areas)}, every day {f.hoursLabel}. Product names, photos and descriptions come from
          stores and makers; packaging can change. Our pharmacy section has over-the-counter and wellness
          products only.
        </p>
      </ContentSection>

      <ContentSection id="account" title="Your account">
        <p>
          You sign in with your mobile number and a one-time code. Keep codes to yourself: anyone with your
          code can order in your name. You must give a correct name, phone number and address for delivery.
        </p>
      </ContentSection>

      <ContentSection id="orders" title="Orders and prices">
        <ul>
          <li>
            Prices, fees and stock are those shown at checkout for your area. Your order is confirmed when we
            accept it.
          </li>
          <li>
            Items sold by weight are charged by their real weight. Missing items come off your bill. If an
            item costs more than shown, or you chose to be asked, we ask before replacing it; with no answer
            within {f.approvalTimeoutMinutes} minutes we leave it out.
          </li>
          <li>Delivery and small-order fees never go up after you place an order.</li>
          {f.onlineOffered ? (
            <li>If you paid online, the amount we charge never goes above what you paid.</li>
          ) : null}
          <li>
            We may refuse or cancel an order, for example if items are unavailable or the address is outside
            our areas. If you paid, we refund you in full.
          </li>
        </ul>
      </ContentSection>

      <ContentSection id="payment" title="Payment">
        <ul>
          {f.codOffered ? (
            <li>Cash on delivery: pay the rider the final amount shown on your order page.</li>
          ) : null}
          {f.onlineOffered ? (
            <li>
              Online: pay through PayStation at checkout. We start on your order only after the payment is
              confirmed.
            </li>
          ) : null}
        </ul>
      </ContentSection>

      <ContentSection id="delivery" title="Delivery">
        <p>
          We aim to arrive within the window you chose. Someone needs to receive the order and give the rider
          the 4-digit code from the order page. If we cannot reach you or deliver, we contact you to arrange
          what happens next.
        </p>
      </ContentSection>

      <ContentSection id="cancel" title="Cancelling, returns and refunds">
        <ul>
          <li>You can cancel from your order page until we start shopping for it.</li>
          <li>
            If something you received is damaged, wrong or missing, <Link href="/contact">tell us</Link> as
            soon as you can, ideally the same day, with your order number.
          </li>
          <li>Refunds go back the way you paid and are checked by our team before the money is sent.</li>
        </ul>
      </ContentSection>

      <ContentSection id="law" title="Changes and law">
        <p>
          We may update these terms; the version on this page when you order applies to that order. These
          terms are governed by the laws of Bangladesh.
        </p>
      </ContentSection>

      <ContentSection id="who" title="Who we are">
        <BusinessLines b={b} />
      </ContentSection>
    </ContentPage>
  );
}

export default function TermsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TermsContent />
    </Suspense>
  );
}
