"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { type ApiError, api } from "@/components/shop/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const toPaisa = (v: string) => Math.round(Number(v) * 100);

/** New coupon. Times are entered in Dhaka time and sent with the +06:00 offset. */
export function CouponCreateForm({ zones }: { zones: { code: string; nameEn: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    code: "",
    type: "flat" as "flat" | "percent" | "free_delivery",
    amount: "",
    percent: "",
    maxDiscount: "",
    minOrder: "",
    description: "",
    startsAt: "",
    endsAt: "",
    limitTotal: "",
    perUser: "1",
    firstOrderOnly: false,
    showOnOffers: false,
    zones: [] as string[],
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: unknown) => setF((x) => ({ ...x, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const body: Record<string, unknown> = {
      code: f.code.trim(),
      type: f.type,
      description: f.description.trim() || null,
      startsAt: `${f.startsAt}:00+06:00`,
      endsAt: `${f.endsAt}:00+06:00`,
      minOrderPaisa: f.minOrder ? toPaisa(f.minOrder) : 0,
      usageLimitPerUser: Number(f.perUser) || 1,
      usageLimitTotal: f.limitTotal ? Number(f.limitTotal) : null,
      firstOrderOnly: f.firstOrderOnly,
      showOnOffers: f.showOnOffers,
      zones: f.zones,
    };
    if (f.type === "flat") body.amountPaisa = toPaisa(f.amount);
    if (f.type === "percent") {
      body.percentBps = Math.round(Number(f.percent) * 100);
      body.maxDiscountPaisa = f.maxDiscount ? toPaisa(f.maxDiscount) : null;
    }
    try {
      await api("POST", "/api/v1/admin/coupons", body);
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  if (!open) return <Button onClick={() => setOpen(true)}>New coupon</Button>;
  return (
    <form
      onSubmit={submit}
      className="grid gap-4 rounded-lg border border-stone-200 bg-white p-5 md:grid-cols-3"
      noValidate
    >
      <Input
        label="Code"
        value={f.code}
        onChange={(e) => set("code", e.target.value.toUpperCase())}
        hint="3–30 letters, digits, - or _"
      />
      <label className="flex flex-col gap-1.5 text-body-sm font-medium">
        Type
        <select
          value={f.type}
          onChange={(e) => set("type", e.target.value)}
          className="h-11 rounded-sm border border-stone-200 bg-white px-3 text-body"
        >
          <option value="flat">Amount off</option>
          <option value="percent">Percent off</option>
          <option value="free_delivery">Free delivery</option>
        </select>
      </label>
      {f.type === "flat" ? (
        <Input
          label="Amount off"
          prefix="৳"
          inputMode="decimal"
          value={f.amount}
          onChange={(e) => set("amount", e.target.value)}
        />
      ) : f.type === "percent" ? (
        <div className="grid grid-cols-2 gap-2">
          <Input
            label="Percent"
            suffix="%"
            inputMode="decimal"
            value={f.percent}
            onChange={(e) => set("percent", e.target.value)}
          />
          <Input
            label="Max off"
            prefix="৳"
            inputMode="decimal"
            value={f.maxDiscount}
            onChange={(e) => set("maxDiscount", e.target.value)}
          />
        </div>
      ) : (
        <p className="self-end text-body-sm text-ink-600">
          Waives the delivery fee (not the small order fee).
        </p>
      )}
      <Input
        label="Starts (Dhaka time)"
        type="datetime-local"
        value={f.startsAt}
        onChange={(e) => set("startsAt", e.target.value)}
      />
      <Input
        label="Ends (Dhaka time)"
        type="datetime-local"
        value={f.endsAt}
        onChange={(e) => set("endsAt", e.target.value)}
      />
      <Input
        label="Minimum items total"
        prefix="৳"
        inputMode="decimal"
        value={f.minOrder}
        onChange={(e) => set("minOrder", e.target.value)}
      />
      <Input
        label="Total uses (blank = no limit)"
        inputMode="numeric"
        value={f.limitTotal}
        onChange={(e) => set("limitTotal", e.target.value)}
      />
      <Input
        label="Uses per customer"
        inputMode="numeric"
        value={f.perUser}
        onChange={(e) => set("perUser", e.target.value)}
      />
      <label className="flex min-h-11 items-center gap-2 self-end text-body-sm">
        <input
          type="checkbox"
          className="size-4 accent-green-700"
          checked={f.firstOrderOnly}
          onChange={(e) => set("firstOrderOnly", e.target.checked)}
        />
        First order only
      </label>
      <label className="flex min-h-11 items-center gap-2 self-end text-body-sm">
        <input
          type="checkbox"
          className="size-4 accent-green-700"
          checked={f.showOnOffers}
          onChange={(e) => set("showOnOffers", e.target.checked)}
        />
        Show on the Offers page
      </label>
      <Input
        className="md:col-span-2"
        label="Description (shown to customers)"
        value={f.description}
        onChange={(e) => set("description", e.target.value)}
      />
      <fieldset className="text-body-sm">
        <legend className="font-medium">Areas (none = all)</legend>
        <div className="mt-1 flex flex-wrap gap-3">
          {zones.map((z) => (
            <label key={z.code} className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-green-700"
                checked={f.zones.includes(z.code)}
                onChange={(e) =>
                  set("zones", e.target.checked ? [...f.zones, z.code] : f.zones.filter((c) => c !== z.code))
                }
              />
              {z.nameEn}
            </label>
          ))}
        </div>
      </fieldset>
      <p aria-live="polite" className="text-body-sm text-danger-600 empty:hidden md:col-span-3">
        {error}
      </p>
      <div className="flex gap-2 md:col-span-3">
        <Button type="submit" loading={busy} disabled={!f.code || !f.startsAt || !f.endsAt}>
          Create coupon
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** One PATCH flag on a coupon (pause / resume, list on the Offers page). */
export function CouponToggle({
  id,
  active,
  field = "isActive",
}: {
  id: string;
  active: boolean;
  field?: "isActive" | "showOnOffers";
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="secondary"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await api("PATCH", `/api/v1/admin/coupons/${id}`, { [field]: !active });
            router.refresh();
          } catch (err) {
            setError((err as ApiError).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {field === "isActive"
          ? active
            ? "Pause"
            : "Turn on"
          : active
            ? "Hide from Offers"
            : "Show on Offers"}
      </Button>
      <span aria-live="polite" className="text-caption text-danger-600 empty:hidden">
        {error}
      </span>
    </span>
  );
}
