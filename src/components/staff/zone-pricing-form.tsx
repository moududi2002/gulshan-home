"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { type ApiError, api } from "@/components/shop/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Values = {
  deliveryFeePaisa: number;
  freeDeliveryMinSubtotalPaisa: number | null;
  smallOrderBelowSubtotalPaisa: number | null;
  smallOrderFeePaisa: number;
  minOrderSubtotalPaisa: number;
  codMaxOrderTotalPaisa: number | null;
};
const FIELDS: { key: keyof Values; label: string; optional?: boolean }[] = [
  { key: "deliveryFeePaisa", label: "Delivery fee" },
  { key: "freeDeliveryMinSubtotalPaisa", label: "Free delivery from", optional: true },
  { key: "smallOrderBelowSubtotalPaisa", label: "Small order fee below", optional: true },
  { key: "smallOrderFeePaisa", label: "Small order fee" },
  { key: "minOrderSubtotalPaisa", label: "Minimum order" },
  { key: "codMaxOrderTotalPaisa", label: "Cash on delivery up to", optional: true },
];
const taka = (p: number | null) => (p == null ? "" : String(p / 100));

/**
 * Schedules a new pricing version for one area (Super Admin only). Old versions stay as
 * history; orders already placed keep the prices they were placed with.
 */
export function ZonePricingForm({ zoneId, current }: { zoneId: string; current: Values }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<Record<keyof Values, string>>(
    Object.fromEntries(FIELDS.map((f) => [f.key, taka(current[f.key])])) as Record<keyof Values, string>,
  );
  const [from, setFrom] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = { zoneId, reason: reason.trim() };
    for (const f of FIELDS)
      body[f.key] = v[f.key].trim() === "" && f.optional ? null : Math.round(Number(v[f.key]) * 100);
    if (from) body.effectiveFrom = `${from}:00+06:00`;
    try {
      await api("POST", "/api/v1/admin/finance-config/zone-pricing", body);
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Schedule a change
      </Button>
    );
  return (
    <form
      onSubmit={submit}
      className="mt-3 grid gap-3 rounded-md border border-stone-200 bg-stone-100 p-4 sm:grid-cols-2"
      noValidate
    >
      {FIELDS.map((f) => (
        <Input
          key={f.key}
          label={f.label}
          prefix="৳"
          inputMode="decimal"
          hint={f.optional ? "Blank = off" : undefined}
          value={v[f.key]}
          onChange={(e) => setV({ ...v, [f.key]: e.target.value.replace(/[^\d.]/g, "") })}
        />
      ))}
      <Input
        label="Starts (Dhaka time)"
        type="datetime-local"
        hint="Blank = now"
        value={from}
        onChange={(e) => setFrom(e.target.value)}
      />
      <Input label="Reason (kept in history)" value={reason} onChange={(e) => setReason(e.target.value)} />
      <p aria-live="polite" className="text-body-sm text-danger-600 empty:hidden sm:col-span-2">
        {error}
      </p>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" loading={busy} disabled={reason.trim().length < 3}>
          Save new version
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
