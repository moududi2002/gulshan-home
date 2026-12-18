import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ContentPage, ContentSection } from "@/components/shop/content-page";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { getDb } from "@/server/db/client";
import { getHelpFacts } from "@/server/web/help-info";
import { joinAnd } from "@/server/web/site-info";
import { connection } from "next/server";

export const metadata: Metadata = {
  title: "About us",
  description: "Who we are and how Gulshan Home shops and delivers your groceries from local stores.",
};

async function AboutContent() {
  await connection();
  const f = await getHelpFacts(getDb());
  const name = f.business.tradeName;
  return (
    <ContentPage
      title={`About ${name}`}
      intro={
        <p>
          {name} brings groceries and daily essentials from the shops and markets near you to your door in{" "}
          {joinAnd(f.areas)}. You order online; our team does the shopping and our own riders deliver.
        </p>
      }
    >
      <ContentSection id="how" title="How we work">
        <ol>
          <li>You choose your area and order from what local stores have in stock there.</li>
          <li>Our team buys your items from nearby stores, checking freshness and dates as they go.</li>
          <li>
            If something is missing or costs more, we follow the choice you made for that item. Anything that
            would cost you more waits for your approval
            {f.approvalTimeoutMinutes ? ` (we wait ${f.approvalTimeoutMinutes} minutes for your answer)` : ""}
            .
          </li>
          <li>
            A {name} rider brings your bags. You give the rider a 4-digit code so we know it reached you.
          </li>
        </ol>
      </ContentSection>

      <ContentSection id="when" title="Where and when">
        <p>
          We deliver in {joinAnd(f.areas)}, every day {f.hoursLabel}. You can pick a{" "}
          {f.slotMinutes === 60 ? "one-hour" : `${f.slotMinutes}-minute`} delivery window up to{" "}
          {f.bookingDaysAhead} {f.bookingDaysAhead === 1 ? "day" : "days"} ahead
          {f.asapEnabled
            ? `, or ask for delivery as soon as possible (usually about ${f.asapTargetMinutes} minutes) when riders are free`
            : ""}
          .
        </p>
      </ContentSection>

      <ContentSection id="promises" title="What you can count on">
        <ul>
          <li>Delivery and small-order fees never go up after you place an order.</li>
          <li>If an item is missing or weighs less, your total goes down.</li>
          {f.onlineOffered ? <li>If you paid online, your total never goes above what you paid.</li> : null}
          <li>Stores see what to pick, not your name, phone number or address.</li>
          <li>
            The rider&apos;s phone shares its location only while your order is on the way, and those location
            points are deleted {f.trackingRetentionDays} days after delivery.
          </li>
        </ul>
      </ContentSection>

      <ContentSection id="talk" title="Talk to us">
        <p>
          Questions, a missing item or an idea for a product we should stock:{" "}
          <Link href="/contact">contact us</Link>. Common answers are in the <Link href="/faq">FAQ</Link>.
        </p>
      </ContentSection>
    </ContentPage>
  );
}

export default function AboutPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AboutContent />
    </Suspense>
  );
}
