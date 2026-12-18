"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatPaisa } from "@/lib/money";
import { type ApiError, api } from "./api";

/** Cancel button, shown only while the server still allows the customer to cancel. */
export function CancelOrderButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await api("POST", `/api/v1/me/orders/${orderId}/cancel`, {});
      router.refresh();
      setConfirming(false);
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body-sm">Cancel this order?</span>
          <Button variant="danger" size="sm" loading={busy} onClick={cancel}>
            Yes, cancel
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
            Keep order
          </Button>
        </div>
      ) : (
        <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
          Cancel order
        </Button>
      )}
      <p aria-live="polite" className="mt-2 text-body-sm text-danger-600 empty:hidden">
        {error}
      </p>
    </div>
  );
}

export type PendingSubstitution = {
  id: string;
  originalName: string;
  originalLabel: string;
  originalQuantity: number;
  replacementName: string | null;
  replacementLabel: string | null;
  replacementQuantity: number | null;
  replacementUnitPricePaisa: number | null;
  priceDiffPaisa: number;
  expiresAt: string | null;
};

/** One proposal the customer must accept or decline (a substitute or a higher price). */
export function SubstitutionDecision({ s }: { s: PendingSubstitution }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sameItem = !s.replacementName || s.replacementName === s.originalName;

  async function decide(accept: boolean) {
    setBusy(accept ? "accept" : "decline");
    setError(null);
    try {
      await api("POST", `/api/v1/me/substitutions/${s.id}/decision`, { accept });
      router.refresh();
    } catch (err) {
      setError((err as ApiError).message);
      setBusy(null);
    }
  }

  return (
    <li className="rounded-md border border-saffron-500/60 bg-white p-4">
      <p className="text-body font-medium">
        {sameItem ? `${s.originalName} costs more today` : `Replace ${s.originalName} (${s.originalLabel})`}
      </p>
      <p className="mt-1 text-body-sm text-ink-600">
        {sameItem
          ? "The shop's price went up."
          : `with ${s.replacementName}${s.replacementLabel ? ` (${s.replacementLabel})` : ""} × ${s.replacementQuantity ?? s.originalQuantity}`}
        {s.replacementUnitPricePaisa != null ? ` at ${formatPaisa(s.replacementUnitPricePaisa)} each` : ""}.{" "}
        {s.priceDiffPaisa > 0
          ? `Your total goes up by ${formatPaisa(s.priceDiffPaisa)}.`
          : s.priceDiffPaisa < 0
            ? `Your total goes down by ${formatPaisa(-s.priceDiffPaisa)}.`
            : "Your total stays the same."}
      </p>
      <p className="mt-1 text-caption text-ink-600">
        If you don&apos;t answer in time, we leave this item out.
      </p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" loading={busy === "accept"} disabled={busy !== null} onClick={() => decide(true)}>
          Accept
        </Button>
        <Button
          size="sm"
          variant="secondary"
          loading={busy === "decline"}
          disabled={busy !== null}
          onClick={() => decide(false)}
        >
          {sameItem ? "Remove item" : "Decline"}
        </Button>
      </div>
      <p aria-live="polite" className="mt-2 text-body-sm text-danger-600 empty:hidden">
        {error}
      </p>
    </li>
  );
}

export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        await api("POST", "/api/v1/auth/logout").catch(() => null);
        router.replace("/");
        router.refresh();
      }}
    >
      Sign out
    </Button>
  );
}

/** Opens PayStation's page for an order waiting for online payment. */
export function PayNowButton({ orderId, label = "Pay now" }: { orderId: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const { paymentUrl } = await api<{ paymentUrl: string }>(
        "POST",
        `/api/v1/me/orders/${orderId}/pay`,
        {},
      );
      window.location.assign(paymentUrl);
    } catch (err) {
      setError((err as ApiError).message);
      setBusy(false);
    }
  }

  return (
    <div>
      <Button loading={busy} onClick={pay}>
        {label}
      </Button>
      <p aria-live="polite" className="mt-2 text-body-sm text-danger-600 empty:hidden">
        {error}
      </p>
    </div>
  );
}

/** Asks for a confirmation link to be sent to a new receipt email. */
export function EmailForm({ current }: { current: string | null }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("POST", "/api/v1/me/email", { email: email.trim() });
      setSent(email.trim());
      setEmail("");
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-2 space-y-2" noValidate>
      <p className="text-body-sm text-ink-600">
        {current ? `Receipts go to ${current}.` : "Add an email to get order receipts."}
      </p>
      <div className="flex items-end gap-2">
        <Input
          className="flex-1"
          label={current ? "New email" : "Email"}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Button type="submit" variant="secondary" loading={busy} disabled={!email.includes("@")}>
          Send link
        </Button>
      </div>
      <p aria-live="polite" className="text-body-sm empty:hidden">
        {sent ? `We sent a confirmation link to ${sent}. Open it to finish.` : null}
      </p>
      <p aria-live="polite" className="text-body-sm text-danger-600 empty:hidden">
        {error}
      </p>
    </form>
  );
}

/** Remove a saved address after a confirm step. Past orders keep their own copy. */
export function RemoveAddressButton({ addressId, label }: { addressId: string; label: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api("DELETE", `/api/v1/me/addresses/${addressId}`);
      router.refresh();
    } catch (err) {
      setError((err as ApiError).message);
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {confirming ? (
        <>
          <span className="text-body-sm">Remove this address?</span>
          <Button variant="danger" size="sm" loading={busy} onClick={remove}>
            Remove
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
            Keep
          </Button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="inline-flex min-h-11 items-center text-body-sm font-medium text-ink-600 underline underline-offset-4 hover:text-danger-600"
        >
          Remove<span className="sr-only"> address {label}</span>
        </button>
      )}
      <span aria-live="polite" className="text-body-sm text-danger-600 empty:hidden">
        {error}
      </span>
    </span>
  );
}

/** The customer's name, shown to their rider and on their reviews (as "First L."). */
export function NameForm({ current }: { current: string | null }) {
  const router = useRouter();
  const [name, setName] = useState(current ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api("PATCH", "/api/v1/me/profile", { name: name.trim() || null });
      setMsg({ ok: true, text: "Saved." });
      router.refresh();
    } catch (err) {
      setMsg({ ok: false, text: (err as ApiError).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-2 space-y-2" noValidate>
      <div className="flex items-end gap-2">
        <Input
          className="flex-1"
          label="Your name"
          autoComplete="name"
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          hint="Reviews show your first name and initial only."
        />
        <Button type="submit" variant="secondary" loading={busy} disabled={name.trim() === (current ?? "")}>
          Save
        </Button>
      </div>
      <p
        aria-live="polite"
        className={`text-body-sm empty:hidden ${msg?.ok ? "text-success-600" : "text-danger-600"}`}
      >
        {msg?.text}
      </p>
    </form>
  );
}
