import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { BusinessLines } from "@/components/shop/business-lines";
import { ContentPage, ContentSection } from "@/components/shop/content-page";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { SupportRequestForm } from "@/components/shop/support-forms";
import { buttonVariants } from "@/components/ui/button";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { getBusinessProfile } from "@/server/modules/settings/settings.service";
import { getShopContext } from "@/server/web/shop-context";
import { supportFormOptions } from "@/server/web/support-page-data";

export const metadata: Metadata = {
  title: "Contact us",
  description: "Ask about an order, a delivery or your account. We answer every message.",
};

async function ContactContent({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  await connection();
  const [{ db, userId }, { order }] = await Promise.all([getShopContext(), searchParams]);
  const business = await getBusinessProfile(db);
  const defaultOrderId = idParam.safeParse(order).success ? order : undefined;
  const options = userId ? await supportFormOptions(db, userId) : null;
  const next = `/contact${defaultOrderId ? `?order=${defaultOrderId}` : ""}`;
  return (
    <ContentPage
      title="Contact us"
      intro={
        <p>
          A problem with an order, a question about delivery, or something else? Send us a message and our
          support team will answer here and by SMS.
        </p>
      }
    >
      <ContentSection id="message" title="Send us a message">
        {options ? (
          <>
            <SupportRequestForm
              categories={options.categories}
              orders={options.orders}
              defaultOrderId={
                options.orders.some((o) => o.id === defaultOrderId) ? defaultOrderId : undefined
              }
            />
            <p className="text-body-sm text-ink-600">
              See your earlier messages in <Link href="/account/support">My account › Support</Link>.
            </p>
          </>
        ) : (
          <div className="rounded-lg border border-stone-200 bg-white p-5">
            <p>
              Please sign in with your phone number first, so we can find your orders and answer you safely.
            </p>
            <Link
              data-button
              href={`/login?next=${encodeURIComponent(next)}`}
              className={buttonVariants({ className: "mt-4" })}
            >
              Sign in to send a message
            </Link>
          </div>
        )}
      </ContentSection>
      <ContentSection id="reach" title="Other ways to reach us">
        <BusinessLines b={business} withContactLink={false} />
        {business.whatsappPhone ? (
          <p>
            WhatsApp:{" "}
            <a href={`https://wa.me/${business.whatsappPhone.replace(/\D/g, "")}`} rel="noopener noreferrer">
              {business.whatsappPhone}
            </a>
          </p>
        ) : null}
        <p>
          Many answers are already in our <Link href="/faq">frequently asked questions</Link>.
        </p>
      </ContentSection>
    </ContentPage>
  );
}

export default function ContactPage({ searchParams }: PageProps<"/contact">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ContactContent searchParams={searchParams as Promise<{ order?: string }>} />
    </Suspense>
  );
}
