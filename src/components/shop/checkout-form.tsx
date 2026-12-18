"use client";

import { AlertCircle, Banknote, Check, Clock, MapPin, Plus, Smartphone, Tag } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dhakaDayKey, formatDay, formatWindow } from "@/lib/dhaka-time";
import { formatPaisa } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { LatLng, MapConfig } from "@/components/maps/google-maps";
import { AddressPin } from "./address-pin";
import { ApiError, api } from "./api";
import { useCart } from "./cart-context";

export type CheckoutAddress = {
  id: string;
  label: string | null;
  recipientName: string;
  recipientPhone: string;
  line: string;
  isDefault: boolean;
};
type Slot = { id: string; startsAt: string; endsAt: string; available: boolean };
type Breakdown = {
  itemsSubtotalPaisa: number;
  discountPaisa: number;
  deliveryFeePaisa: number;
  deliveryFeeWaived: boolean;
  smallOrderFeePaisa: number;
  vatPaisa: number;
  roundingPaisa: number;
  grandTotalPaisa: number;
};
type Coupon = { code: string; description: string | null; discountPaisa: number; freeDelivery: boolean };

type Method = "cod" | "paystation";

const BLOCKER_TEXT: Record<string, string> = {
  below_min_order: "Your items are below this area's minimum order. Add a little more to continue.",
  cod_limit_exceeded:
    "This total is above the cash on delivery limit, and online payment is not available. Please reduce the order.",
};

/**
 * The server's estimate is for cash on delivery. Online payment is always charged in whole
 * taka, so re-round the same total for it (the server still decides the final amount).
 */
function forMethod(b: Breakdown, method: Method): Breakdown {
  if (method === "cod") return b;
  const before = b.grandTotalPaisa - b.roundingPaisa;
  const roundingPaisa = Math.round(before / 100) * 100 - before;
  return { ...b, roundingPaisa, grandTotalPaisa: before + roundingPaisa };
}

function Section({
  n,
  title,
  icon,
  children,
}: {
  n: number;
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={`step-${n}`} className="rounded-lg border border-stone-200 bg-white p-5 md:p-6">
      <h2 id={`step-${n}`} className="flex items-center gap-2 text-h3 font-semibold">
        <span className="text-green-700">{icon}</span>
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Choice({
  name,
  checked,
  onChange,
  disabled,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label
      className={cn(
        "flex min-h-11 cursor-pointer items-start gap-3 rounded-md border p-3 transition-colors duration-120",
        checked ? "border-green-600 bg-green-50" : "border-stone-200 hover:border-green-300",
        disabled && "cursor-not-allowed opacity-50 hover:border-stone-200",
      )}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        className="mt-1 size-4 accent-green-700"
      />
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  );
}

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

const EMPTY_ADDRESS = {
  recipientName: "",
  recipientPhone: "",
  house: "",
  road: "",
  flat: "",
  floor: "",
  landmark: "",
  deliveryNote: "",
};

/**
 * Checkout: address, delivery time, payment and coupon. The total shown is the server's
 * estimate; if the server's final total differs, nothing is ordered and the new total is
 * shown for the customer to confirm.
 */
export function CheckoutForm({
  zone,
  addresses: initialAddresses,
  otherAreaAddresses,
  slots,
  asap,
  paymentMethods,
  onlineChargeToCustomer,
  map,
}: {
  zone: { code: string; nameEn: string };
  addresses: CheckoutAddress[];
  otherAreaAddresses: number;
  slots: Slot[];
  asap: { targetMinutes: number } | null;
  /** Methods the admin switched on that are also connected. */
  paymentMethods: Method[];
  /** The gateway's charge is added on PayStation's page. */
  onlineChargeToCustomer: boolean;
  /** Google Maps settings, or null when maps are not configured. */
  map: MapConfig;
}) {
  const router = useRouter();
  const { cart, replace } = useCart();
  const est = cart.estimate;

  const [addresses, setAddresses] = useState(initialAddresses);
  const [addressId, setAddressId] = useState(
    initialAddresses.find((a) => a.isDefault)?.id ?? initialAddresses[0]?.id ?? null,
  );
  const [adding, setAdding] = useState(initialAddresses.length === 0);
  const [draft, setDraft] = useState(EMPTY_ADDRESS);
  const [pin, setPin] = useState<LatLng | null>(null);
  const [addrErrors, setAddrErrors] = useState<string | null>(null);
  const [savingAddr, setSavingAddr] = useState(false);

  const firstSlot = slots.find((s) => s.available)?.id ?? null;
  const [deliveryType, setDeliveryType] = useState<"scheduled" | "asap">(
    firstSlot || !asap ? "scheduled" : "asap",
  );
  const [slotId, setSlotId] = useState<string | null>(firstSlot);

  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<Coupon | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [checkingCoupon, setCheckingCoupon] = useState(false);

  const [method, setMethod] = useState<Method | null>(paymentMethods[0] ?? null);
  const [note, setNote] = useState("");
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [confirmed, setConfirmed] = useState<Breakdown | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);

  const days = useMemo(() => {
    const map = new Map<string, Slot[]>();
    for (const s of slots) map.set(dhakaDayKey(s.startsAt), [...(map.get(dhakaDayKey(s.startsAt)) ?? []), s]);
    return [...map.entries()];
  }, [slots]);
  const [day, setDay] = useState<string | null>(null);
  const activeDay =
    day ?? (firstSlot ? dhakaDayKey(slots.find((x) => x.id === firstSlot)!.startsAt) : days[0]?.[0]);

  // Summary: the server's confirmed numbers win; otherwise its cash-on-delivery estimate.
  // With a coupon, show our best estimate of the discounted total; the server still decides.
  const withCoupon = (b: Breakdown): Breakdown => {
    if (!coupon) return forMethod(b, method ?? "cod");
    const discount = Math.min(coupon.discountPaisa, b.itemsSubtotalPaisa);
    const waive = coupon.freeDelivery && !b.deliveryFeeWaived ? b.deliveryFeePaisa : 0;
    const discounted: Breakdown = {
      ...b,
      discountPaisa: discount,
      deliveryFeePaisa: b.deliveryFeePaisa - waive,
      deliveryFeeWaived: b.deliveryFeeWaived || waive > 0,
      grandTotalPaisa: Math.max(0, b.grandTotalPaisa - discount - waive),
    };
    return forMethod(discounted, method ?? "cod");
  };
  const shown: Breakdown | null = confirmed ?? (est ? withCoupon({ ...est }) : null);
  // The cash limit only matters when paying cash.
  const blockers = (est?.blockers ?? []).filter((b) => method === "cod" || b !== "cod_limit_exceeded");
  const lineIssues = cart.lines.some((l) => l.issues.length > 0);

  function resetConfirmation() {
    setConfirmed(null);
  }

  async function saveAddress(e: FormEvent) {
    e.preventDefault();
    setAddrErrors(null);
    setSavingAddr(true);
    const opt = (v: string) => v.trim() || null;
    try {
      const { address } = await api<{ address: { id: string; isDefault: boolean } }>(
        "POST",
        "/api/v1/me/addresses",
        {
          zone: zone.code,
          recipientName: draft.recipientName,
          recipientPhone: draft.recipientPhone,
          house: draft.house,
          road: draft.road,
          flat: opt(draft.flat),
          floor: opt(draft.floor),
          landmark: opt(draft.landmark),
          deliveryNote: opt(draft.deliveryNote),
          lat: pin?.lat ?? null,
          lng: pin?.lng ?? null,
        },
      );
      const line = [
        draft.house,
        draft.road,
        draft.flat && `Flat ${draft.flat}`,
        draft.floor && `Floor ${draft.floor}`,
      ]
        .filter(Boolean)
        .join(", ");
      setAddresses((list) => [
        ...list,
        {
          id: address.id,
          label: null,
          recipientName: draft.recipientName,
          recipientPhone: draft.recipientPhone,
          line,
          isDefault: address.isDefault,
        },
      ]);
      setAddressId(address.id);
      setDraft(EMPTY_ADDRESS);
      setPin(null);
      setAdding(false);
    } catch (err) {
      const e2 = err as ApiError;
      setAddrErrors(
        e2.code === "bad_request" && e2.details
          ? "Please check the highlighted details and try again."
          : e2.message,
      );
    } finally {
      setSavingAddr(false);
    }
  }

  async function applyCoupon() {
    setCouponError(null);
    setCheckingCoupon(true);
    try {
      const r = await api<{
        coupon: { code: string; description: string | null };
        discountPaisa: number;
        freeDelivery: boolean;
      }>("POST", "/api/v1/me/coupons/check", { code: couponInput.trim() });
      setCoupon({
        code: r.coupon.code,
        description: r.coupon.description,
        discountPaisa: r.discountPaisa,
        freeDelivery: r.freeDelivery,
      });
      resetConfirmation();
    } catch (err) {
      setCouponError((err as ApiError).message);
    } finally {
      setCheckingCoupon(false);
    }
  }

  async function placeOrder() {
    if (!shown || !addressId || !method) return;
    setError(null);
    setPlacing(true);
    try {
      const r = await api<{ order: { id: string } }>("POST", "/api/v1/checkout", {
        addressId,
        deliveryType,
        slotId: deliveryType === "scheduled" ? slotId : null,
        paymentMethod: method,
        customerNote: note.trim() || null,
        couponCode: coupon?.code ?? null,
        expectedTotalPaisa: shown.grandTotalPaisa,
        idempotencyKey,
      });
      const fresh = await api<{ cart: typeof cart }>("GET", "/api/v1/cart").catch(() => null);
      if (fresh) replace(fresh.cart);
      if (method === "paystation") {
        // The order waits for payment; PayStation's page takes it from here.
        const pay = await api<{ paymentUrl: string }>(
          "POST",
          `/api/v1/me/orders/${r.order.id}/pay`,
          {},
        ).catch(() => null);
        if (pay) {
          window.location.assign(pay.paymentUrl);
          return;
        }
        router.push(`/account/orders/${r.order.id}?payment=start_failed`);
        return;
      }
      router.push(`/account/orders/${r.order.id}?placed=1`);
    } catch (err) {
      const e2 = err as ApiError;
      const reason = e2.details?.reason;
      if (reason === "total_changed" && e2.details?.breakdown) {
        setConfirmed(e2.details.breakdown as Breakdown);
        setError(
          "The total changed (prices, fees or your coupon). Please check the new total and place the order again.",
        );
      } else {
        setError(e2.message);
        if (reason === "slot_full" || reason === "slot_closed") router.refresh();
      }
      setPlacing(false);
    }
  }

  const needsSlot = deliveryType === "scheduled" && !slotId;
  const canPlace =
    !!shown &&
    !!addressId &&
    !adding &&
    !needsSlot &&
    blockers.length === 0 &&
    !lineIssues &&
    !!method &&
    cart.itemCount > 0;

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px] lg:items-start">
      <div className="space-y-5">
        <Section n={1} title="Delivery address" icon={<MapPin aria-hidden />}>
          {addresses.length > 0 ? (
            <div className="space-y-2" role="radiogroup" aria-label="Saved addresses">
              {addresses.map((a) => (
                <Choice
                  key={a.id}
                  name="address"
                  checked={addressId === a.id && !adding}
                  onChange={() => {
                    setAddressId(a.id);
                    setAdding(false);
                  }}
                >
                  <span className="block text-body font-medium">
                    {a.recipientName}
                    {a.label ? (
                      <span className="ml-2 text-body-sm font-normal text-ink-600">{a.label}</span>
                    ) : null}
                  </span>
                  <span className="block text-body-sm text-ink-600">
                    {a.line}, {zone.nameEn}
                  </span>
                  <span className="block text-body-sm text-ink-600 tabular-nums">{a.recipientPhone}</span>
                </Choice>
              ))}
            </div>
          ) : null}
          {otherAreaAddresses > 0 ? (
            <p className="mt-3 text-body-sm text-ink-600">
              {otherAreaAddresses === 1
                ? "One saved address is"
                : `${otherAreaAddresses} saved addresses are`}{" "}
              in another area. Change your delivery area to use {otherAreaAddresses === 1 ? "it" : "them"}.
            </p>
          ) : null}
          {adding ? (
            <form onSubmit={saveAddress} className="mt-4 grid gap-4 sm:grid-cols-2" noValidate>
              <Input
                label="Recipient name"
                autoComplete="name"
                value={draft.recipientName}
                onChange={(e) => setDraft({ ...draft, recipientName: e.target.value })}
                required
              />
              <Input
                label="Mobile number"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                placeholder="01XXXXXXXXX"
                value={draft.recipientPhone}
                onChange={(e) => setDraft({ ...draft, recipientPhone: e.target.value })}
                required
              />
              <Input
                label="House"
                placeholder="House 12"
                value={draft.house}
                onChange={(e) => setDraft({ ...draft, house: e.target.value })}
                required
              />
              <Input
                label="Road"
                placeholder="Road 27"
                value={draft.road}
                onChange={(e) => setDraft({ ...draft, road: e.target.value })}
                required
              />
              <Input
                label="Flat (optional)"
                value={draft.flat}
                onChange={(e) => setDraft({ ...draft, flat: e.target.value })}
              />
              <Input
                label="Floor (optional)"
                value={draft.floor}
                onChange={(e) => setDraft({ ...draft, floor: e.target.value })}
              />
              <Input
                className="sm:col-span-2"
                label="Landmark (optional)"
                value={draft.landmark}
                onChange={(e) => setDraft({ ...draft, landmark: e.target.value })}
              />
              <Input
                className="sm:col-span-2"
                label="Note for the rider (optional)"
                placeholder="Gate code, guard's name…"
                value={draft.deliveryNote}
                onChange={(e) => setDraft({ ...draft, deliveryNote: e.target.value })}
              />
              <p className="text-body-sm text-ink-600 sm:col-span-2">Area: {zone.nameEn}</p>
              <AddressPin map={map} zoneCode={zone.code} value={pin} onChange={setPin} />
              {addrErrors ? (
                <p
                  role="alert"
                  className="flex items-center gap-2 text-body-sm text-danger-600 sm:col-span-2"
                >
                  <AlertCircle className="size-4" aria-hidden /> {addrErrors}
                </p>
              ) : null}
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" loading={savingAddr}>
                  Save address
                </Button>
                {addresses.length > 0 ? (
                  <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                    Cancel
                  </Button>
                ) : null}
              </div>
            </form>
          ) : (
            <Button type="button" variant="secondary" className="mt-3" onClick={() => setAdding(true)}>
              <Plus aria-hidden /> Add a new address
            </Button>
          )}
        </Section>

        <Section n={2} title="Delivery time" icon={<Clock aria-hidden />}>
          <div className="space-y-4">
            {asap ? (
              <Choice
                name="when"
                checked={deliveryType === "asap"}
                onChange={() => {
                  setDeliveryType("asap");
                  resetConfirmation();
                }}
              >
                <span className="block text-body font-medium">As soon as possible</span>
                <span className="block text-body-sm text-ink-600">
                  Usually about {asap.targetMinutes} minutes, during opening hours.
                </span>
              </Choice>
            ) : null}
            {days.length === 0 ? (
              <p className="text-body-sm text-ink-600">
                No delivery slots are open right now. Please try again later.
              </p>
            ) : (
              <>
                <div role="group" aria-label="Delivery day" className="flex gap-2 overflow-x-auto pb-1">
                  {days.map(([day, list]) => (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={day === activeDay}
                      onClick={() => setDay(day)}
                      className={cn(
                        "min-h-11 shrink-0 rounded-full border px-4 text-body-sm font-medium transition-colors duration-120",
                        day === activeDay
                          ? "border-green-700 bg-green-700 text-white"
                          : "border-stone-200 bg-white hover:border-green-300",
                      )}
                    >
                      {formatDay(list[0].startsAt)}
                    </button>
                  ))}
                </div>
                {days
                  .filter(([day]) => day === activeDay)
                  .map(([day, list]) => (
                    <fieldset key={day}>
                      <legend className="sr-only">Slots on {formatDay(list[0].startsAt)}</legend>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {list.map((s) => {
                          const checked = deliveryType === "scheduled" && slotId === s.id;
                          return (
                            <label
                              key={s.id}
                              className={cn(
                                "flex min-h-11 cursor-pointer items-center justify-center rounded-md border px-2 text-center text-body-sm tabular-nums transition-colors duration-120",
                                checked
                                  ? "border-green-600 bg-green-50 font-medium text-green-800"
                                  : "border-stone-200 hover:border-green-300",
                                !s.available &&
                                  "cursor-not-allowed text-ink-600 line-through opacity-60 hover:border-stone-200",
                              )}
                            >
                              <input
                                type="radio"
                                name="slot"
                                className="sr-only"
                                disabled={!s.available}
                                checked={checked}
                                onChange={() => {
                                  setDeliveryType("scheduled");
                                  setSlotId(s.id);
                                  resetConfirmation();
                                }}
                              />
                              {formatWindow(s.startsAt, s.endsAt)}
                              {!s.available ? <span className="sr-only"> (full)</span> : null}
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  ))}
              </>
            )}
          </div>
        </Section>

        <Section n={3} title="Payment" icon={<Banknote aria-hidden />}>
          {paymentMethods.length === 0 ? (
            <p role="alert" className="text-body-sm text-danger-600">
              No payment method is available right now. Please try again later.
            </p>
          ) : (
            <div className="space-y-2" role="radiogroup" aria-label="Payment method">
              {paymentMethods.includes("cod") ? (
                <Choice
                  name="payment"
                  checked={method === "cod"}
                  onChange={() => {
                    setMethod("cod");
                    resetConfirmation();
                  }}
                >
                  <span className="flex items-center gap-2 text-body font-medium">
                    <Banknote className="size-4 text-green-700" aria-hidden /> Cash on delivery
                  </span>
                  <span className="block text-body-sm text-ink-600">
                    Pay the rider when your order arrives. If an item is missing or weighs less, you pay less.
                  </span>
                </Choice>
              ) : null}
              {paymentMethods.includes("paystation") ? (
                <Choice
                  name="payment"
                  checked={method === "paystation"}
                  onChange={() => {
                    setMethod("paystation");
                    resetConfirmation();
                  }}
                >
                  <span className="flex items-center gap-2 text-body font-medium">
                    <Smartphone className="size-4 text-green-700" aria-hidden /> Pay online
                  </span>
                  <span className="block text-body-sm text-ink-600">
                    Mobile banking or card, on PayStation&apos;s secure payment page. If an item is missing or
                    weighs less, we refund the difference.
                    {onlineChargeToCustomer ? " PayStation shows its service charge before you pay." : ""}
                  </span>
                </Choice>
              ) : null}
            </div>
          )}
        </Section>

        <Section n={4} title="Coupon and note" icon={<Tag aria-hidden />}>
          {coupon ? (
            <div className="flex items-center justify-between gap-3 rounded-md border border-green-300 bg-green-50 p-3">
              <p className="text-body-sm">
                <Check className="mr-1 inline size-4 text-green-700" aria-hidden />
                <span className="font-medium">{coupon.code}</span>
                {coupon.description ? <span className="text-ink-600"> · {coupon.description}</span> : null}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCoupon(null);
                  setCouponInput("");
                  resetConfirmation();
                }}
              >
                Remove
              </Button>
            </div>
          ) : (
            <div className="flex items-start gap-2">
              <Input
                className="flex-1"
                label="Coupon code"
                autoCapitalize="characters"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                error={couponError ?? undefined}
              />
              <Button
                type="button"
                variant="secondary"
                className="mt-7"
                loading={checkingCoupon}
                disabled={!couponInput.trim()}
                onClick={applyCoupon}
              >
                Apply
              </Button>
            </div>
          )}
          <div className="mt-4 flex flex-col gap-1.5">
            <label htmlFor="order-note" className="text-body-sm font-medium">
              Note for our team (optional)
            </label>
            <textarea
              id="order-note"
              maxLength={500}
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="rounded-sm border border-stone-200 bg-white p-3 text-body outline-none hover:border-stone-400 focus:border-green-600"
            />
          </div>
        </Section>
      </div>

      <aside
        aria-label="Order summary"
        className="rounded-lg border border-stone-200 bg-white p-5 md:p-6 lg:sticky lg:top-24"
      >
        <h2 className="text-h3 font-semibold">Order summary</h2>
        {shown ? (
          <dl className="mt-4 space-y-2">
            <Row label={`Items (${cart.itemCount})`} value={formatPaisa(shown.itemsSubtotalPaisa)} />
            {shown.discountPaisa > 0 ? (
              <Row
                label={coupon ? `Coupon ${coupon.code}` : "Discount"}
                value={`−${formatPaisa(shown.discountPaisa)}`}
              />
            ) : null}
            <Row
              label="Delivery"
              value={shown.deliveryFeeWaived ? "Free" : formatPaisa(shown.deliveryFeePaisa)}
            />
            {shown.smallOrderFeePaisa > 0 ? (
              <Row label="Small order fee" value={formatPaisa(shown.smallOrderFeePaisa)} />
            ) : null}
            {shown.vatPaisa > 0 ? <Row label="VAT" value={formatPaisa(shown.vatPaisa)} /> : null}
            {shown.roundingPaisa !== 0 ? (
              <Row
                label={method === "cod" ? "Cash rounding" : "Rounding"}
                value={`${shown.roundingPaisa < 0 ? "−" : ""}${formatPaisa(Math.abs(shown.roundingPaisa))}`}
              />
            ) : null}
            <div className="border-t border-stone-200 pt-3">
              <Row strong label="Total to pay" value={formatPaisa(shown.grandTotalPaisa)} />
            </div>
          </dl>
        ) : null}
        <p className="mt-3 text-caption text-ink-600">
          Weighed items and any missing items can lower the final amount. Fees never go up after you order.
        </p>
        {blockers.map((b) => (
          <p key={b} role="alert" className="mt-3 flex gap-2 text-body-sm text-danger-600">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> {BLOCKER_TEXT[b] ?? b}
          </p>
        ))}
        {lineIssues ? (
          <p role="alert" className="mt-3 text-body-sm text-danger-600">
            Some items in your cart need attention. Please fix them in your cart.
          </p>
        ) : null}
        <p aria-live="polite" className="mt-3 text-body-sm text-danger-600 empty:hidden">
          {error}
        </p>
        <Button
          type="button"
          size="lg"
          className="mt-4 w-full"
          loading={placing}
          disabled={!canPlace}
          onClick={placeOrder}
        >
          {confirmed
            ? `Confirm and ${method === "paystation" ? "pay" : "place order"} · ${formatPaisa(confirmed.grandTotalPaisa)}`
            : method === "paystation"
              ? "Place order and pay"
              : "Place order"}
        </Button>
        {!addressId || adding ? (
          <p className="mt-2 text-caption text-ink-600">Save a delivery address to continue.</p>
        ) : null}
        {needsSlot ? (
          <p className="mt-2 text-caption text-ink-600">Choose a delivery time to continue.</p>
        ) : null}
      </aside>
    </div>
  );
}
