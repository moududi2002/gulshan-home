import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CheckoutForm } from "@/components/shop/checkout-form";
import { Container } from "@/components/shop/container";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { livePaymentMethods } from "@/server/modules/orders/checkout.service";
import { getSetting } from "@/server/modules/settings/settings.service";
import { listAddresses } from "@/server/modules/zones/address.service";
import { getSlots } from "@/server/modules/zones/zones.service";
import { mapConfig } from "@/server/web/map-config";
import { getShopContext } from "@/server/web/shop-context";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

async function CheckoutContent() {
  const { db, userId, cart, zoneCode } = await getShopContext();
  if (!userId) redirect("/login?next=/checkout");
  if (cart.itemCount === 0) redirect("/cart");
  if (!zoneCode || !cart.zone) redirect("/delivery-area");

  const [addresses, slots, modes, payments] = await Promise.all([
    listAddresses(db, userId),
    getSlots(db, zoneCode),
    getSetting(db, "delivery_modes"),
    getSetting(db, "payments"),
  ]);
  // Offered = switched on by the admin AND actually connected (credentials present).
  const live = livePaymentMethods();
  const methods = payments.enabledMethods.filter((m) => live.has(m)) as ("cod" | "paystation")[];

  return (
    <Container className="py-8">
      <h1 className="font-display text-h1 font-semibold">Checkout</h1>
      <p className="mt-2 text-body text-ink-600">Delivering to {cart.zone.nameEn}.</p>
      <CheckoutForm
        zone={cart.zone}
        addresses={addresses
          .filter((a) => a.zoneCode === zoneCode)
          .map((a) => ({
            id: a.id,
            label: a.label,
            recipientName: a.recipientName,
            recipientPhone: a.recipientPhone,
            line: [a.house, a.road, a.flat && `Flat ${a.flat}`, a.floor && `Floor ${a.floor}`]
              .filter(Boolean)
              .join(", "),
            isDefault: a.isDefault,
          }))}
        otherAreaAddresses={addresses.filter((a) => a.zoneCode !== zoneCode).length}
        slots={slots}
        asap={modes.asapEnabled ? { targetMinutes: modes.asapTargetMinutes } : null}
        paymentMethods={methods}
        onlineChargeToCustomer={payments.gatewayChargePaidBy === "customer"}
        map={mapConfig()}
      />
    </Container>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CheckoutContent />
    </Suspense>
  );
}
