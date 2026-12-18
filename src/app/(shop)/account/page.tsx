import { eq } from "drizzle-orm";
import { Heart, LifeBuoy, Mail, MapPin, Package, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Container } from "@/components/shop/container";
import { EmailForm, NameForm, RemoveAddressButton, SignOutButton } from "@/components/shop/order-actions";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { users } from "@/server/db/schema";
import { listAddresses } from "@/server/modules/zones/address.service";
import { getShopContext } from "@/server/web/shop-context";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

async function AccountContent() {
  const { db, userId, phone } = await getShopContext();
  if (!userId) redirect("/login?next=/account");
  const [addresses, [me]] = await Promise.all([
    listAddresses(db, userId),
    db.select({ email: users.email, name: users.name }).from(users).where(eq(users.id, userId)),
  ]);
  return (
    <Container className="py-8">
      <h1 className="font-display text-h1 font-semibold">Your account</h1>
      <p className="mt-2 text-body text-ink-600 tabular-nums">Signed in as {phone}</p>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {[
          {
            href: "/account/orders",
            icon: Package,
            title: "My orders",
            body: "Track orders and answer substitution requests.",
          },
          {
            href: "/account/wishlist",
            icon: Heart,
            title: "Wishlist",
            body: "Products you saved for later.",
          },
          {
            href: "/account/support",
            icon: LifeBuoy,
            title: "Support",
            body: "Your messages to our team and their answers.",
          },
        ].map((c) => (
          <Link
            key={c.href}
            href={c.href}
            className="flex items-start gap-3 rounded-lg border border-stone-200 bg-white p-5 hover:border-green-300"
          >
            <c.icon className="mt-0.5 size-5 text-green-700" aria-hidden />
            <span>
              <span className="block text-body font-medium">{c.title}</span>
              <span className="block text-body-sm text-ink-600">{c.body}</span>
            </span>
          </Link>
        ))}
        <section aria-labelledby="addr" className="rounded-lg border border-stone-200 bg-white p-5">
          <h2 id="addr" className="flex items-center gap-2 text-body font-medium">
            <MapPin className="size-5 text-green-700" aria-hidden /> Saved addresses
          </h2>
          {addresses.length === 0 ? (
            <p className="mt-2 text-body-sm text-ink-600">You can add an address at checkout.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {addresses.map((a) => (
                <li key={a.id} className="text-body-sm">
                  <span className="font-medium">{a.recipientName}</span>
                  {a.isDefault ? <span className="ml-2 text-caption text-green-700">Default</span> : null}
                  <span className="block text-ink-600">
                    {[a.house, a.road, a.flat && `Flat ${a.flat}`].filter(Boolean).join(", ")}, {a.zoneNameEn}
                  </span>
                  <RemoveAddressButton
                    addressId={a.id}
                    label={[a.house, a.road].filter(Boolean).join(", ")}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
        <section
          aria-labelledby="name"
          className="rounded-lg border border-stone-200 bg-white p-5 md:col-span-2"
        >
          <h2 id="name" className="flex items-center gap-2 text-body font-medium">
            <UserRound className="size-5 text-green-700" aria-hidden /> Name
          </h2>
          <NameForm current={me?.name ?? null} />
        </section>
        <section
          aria-labelledby="mail"
          className="rounded-lg border border-stone-200 bg-white p-5 md:col-span-2"
        >
          <h2 id="mail" className="flex items-center gap-2 text-body font-medium">
            <Mail className="size-5 text-green-700" aria-hidden /> Email for receipts
          </h2>
          <EmailForm current={me?.email ?? null} />
        </section>
      </div>
      <div className="mt-8">
        <SignOutButton />
      </div>
    </Container>
  );
}

export default function AccountPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AccountContent />
    </Suspense>
  );
}
