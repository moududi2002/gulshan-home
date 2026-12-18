"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { type ApiError, api } from "@/components/shop/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

type Profile = {
  tradeName: string;
  legalName: string | null;
  address: string | null;
  tradeLicenseNo: string | null;
  supportPhone: string | null;
  whatsappPhone: string | null;
  supportEmail: string | null;
  policiesUpdatedOn: string | null;
};
type Key = keyof Profile;

const PHONE = /^\+8801[3-9]\d{8}$/;

/** Business details for the public pages. Empty fields are saved as "not set" and left off the site. */
export function BusinessForm({ current }: { current: Profile }) {
  const router = useRouter();
  const [f, setF] = useState<Record<Key, string>>(
    Object.fromEntries(Object.entries(current).map(([k, v]) => [k, v ?? ""])) as Record<Key, string>,
  );
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: Key) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.trim() || null])) as Record<
      Key,
      string | null
    >;
    const errs: Partial<Record<Key, string>> = {};
    if (!v.tradeName) errs.tradeName = "Required.";
    for (const k of ["supportPhone", "whatsappPhone"] as const)
      if (v[k] && !PHONE.test(v[k]!)) errs[k] = "Use the +8801XXXXXXXXX format.";
    if (v.supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.supportEmail))
      errs.supportEmail = "Check the email.";
    setErrors(errs);
    setMsg(null);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await api("PUT", "/api/v1/admin/settings/business-profile", v);
      setMsg({ ok: true, text: "Saved. The public pages show the new details now." });
      router.refresh();
    } catch (err) {
      setMsg({ ok: false, text: (err as ApiError).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 md:grid-cols-2">
      <Input label="Trade name" value={f.tradeName} onChange={set("tradeName")} error={errors.tradeName} />
      <Input
        label="Registered business name"
        hint="As on the trade licence."
        value={f.legalName}
        onChange={set("legalName")}
      />
      <Input label="Trade licence number" value={f.tradeLicenseNo} onChange={set("tradeLicenseNo")} />
      <Input
        label="Support email"
        type="email"
        value={f.supportEmail}
        onChange={set("supportEmail")}
        error={errors.supportEmail}
      />
      <Input
        label="Support phone"
        placeholder="+8801XXXXXXXXX"
        inputMode="tel"
        value={f.supportPhone}
        onChange={set("supportPhone")}
        error={errors.supportPhone}
      />
      <Input
        label="WhatsApp number"
        placeholder="+8801XXXXXXXXX"
        inputMode="tel"
        value={f.whatsappPhone}
        onChange={set("whatsappPhone")}
        error={errors.whatsappPhone}
      />
      <Textarea
        className="md:col-span-2"
        label="Business address"
        rows={3}
        value={f.address}
        onChange={set("address")}
      />
      <Input
        label="Privacy policy and terms last reviewed"
        type="date"
        hint="Set this after your lawyer has reviewed the pages. It is shown on both."
        value={f.policiesUpdatedOn}
        onChange={set("policiesUpdatedOn")}
      />
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <Button type="submit" loading={busy}>
          Save details
        </Button>
        <p
          aria-live="polite"
          className={`text-body-sm empty:hidden ${msg?.ok ? "text-success-600" : "text-danger-600"}`}
        >
          {msg?.text}
        </p>
      </div>
    </form>
  );
}
