import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { BusinessLines, updatedOn } from "@/components/shop/business-lines";
import { ContentPage, ContentSection } from "@/components/shop/content-page";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { getDb } from "@/server/db/client";
import { getHelpFacts } from "@/server/web/help-info";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What personal information we collect, why, who we share it with and how long we keep it.",
};

/*
 * Written from what the app actually stores and sends (see docs/adr). If a feature changes what
 * personal data is collected or who receives it, this page must change in the same pull request.
 */
async function PrivacyContent() {
  await connection();
  const f = await getHelpFacts(getDb());
  const b = f.business;
  return (
    <ContentPage
      title="Privacy policy"
      meta={updatedOn(b)}
      intro={
        <p>
          This explains what {b.tradeName} collects when you use this website, why, and what you can ask us to
          do with it.
        </p>
      }
    >
      <ContentSection id="collect" title="What we collect">
        <ul>
          <li>
            <span className="font-medium">Mobile number</span>, to sign you in with a one-time code and to
            send order updates by SMS.
          </li>
          <li>
            <span className="font-medium">Name and delivery addresses</span>, including a map pin if you
            choose to add one, so the rider can find you.
          </li>
          <li>
            <span className="font-medium">Email address</span>, only if you add and confirm one, for receipts.
          </li>
          <li>
            <span className="font-medium">Orders</span>: what you bought, prices, substitutes you approved,
            payments and refunds. We need these for delivery, accounts and tax.
          </li>
          <li>
            <span className="font-medium">Security records</span>: sign-in attempts, the IP address and
            browser of requests, and a log of changes made by our staff. These help us stop misuse.
          </li>
        </ul>
        <p>
          We do not store card or mobile-wallet details. Online payments are made on the payment
          provider&apos;s page.
        </p>
      </ContentSection>

      <ContentSection id="share" title="Who sees it">
        <ul>
          <li>
            <span className="font-medium">Stores</span> see the items to pick, never your name, number or
            address.
          </li>
          <li>
            <span className="font-medium">Your rider</span> sees your address and name for the delivery, and
            your phone number once they have picked up your order.
          </li>
          <li>
            <span className="font-medium">Our team</span> sees what they need to run your order or answer your
            question.
          </li>
          <li>
            <span className="font-medium">Service providers</span> that work for us: our SMS provider (your
            number and the message), our email host (your email and the message), the payment provider when
            you pay online (amount, order reference, your name, number and email) and Google Maps when you use
            a map on this site.
          </li>
        </ul>
        <p>We do not sell your information or share it for advertising.</p>
      </ContentSection>

      <ContentSection id="location" title="Location">
        <p>
          This site asks for your location only when you press &ldquo;Use my current location&rdquo; to place
          a map pin. While your order is on the way, the rider&apos;s phone shares the rider&apos;s location
          so you can see how far they are. Those location points are deleted {f.trackingRetentionDays} days
          after the delivery ends.
        </p>
      </ContentSection>

      <ContentSection id="cookies" title="Cookies">
        <p>
          We use two cookies, both needed for the site to work: one keeps you signed in and one remembers your
          cart before you sign in. We do not use advertising or analytics cookies.
        </p>
      </ContentSection>

      <ContentSection id="keep" title="How long we keep it">
        <p>
          We keep your account and order history while your account is open, and order and payment records for
          as long as the law requires for accounts and tax. One-time sign-in codes expire within minutes and
          are stored only in scrambled form.
        </p>
      </ContentSection>

      <ContentSection id="rights" title="Your choices">
        <ul>
          <li>
            Remove saved addresses and change your receipt email in your <Link href="/account">account</Link>.
          </li>
          <li>
            Ask us for a copy of your information, to correct it, or to close your account and delete what we
            are not required to keep. Write to us from the <Link href="/contact">contact page</Link>.
          </li>
        </ul>
      </ContentSection>

      <ContentSection id="contact" title="Who we are">
        <BusinessLines b={b} />
      </ContentSection>
    </ContentPage>
  );
}

export default function PrivacyPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PrivacyContent />
    </Suspense>
  );
}
