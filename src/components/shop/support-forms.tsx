"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, Textarea } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { type ApiError, api } from "./api";

type FieldErrors = Partial<Record<"category" | "subject" | "body", string>>;

/** New support request. Signed-in customers only; may be about one of their recent orders. */
export function SupportRequestForm({
  categories,
  orders,
  defaultOrderId,
}: {
  categories: { value: string; label: string }[];
  orders: { id: string; label: string }[];
  defaultOrderId?: string;
}) {
  const router = useRouter();
  const [category, setCategory] = useState(defaultOrderId ? "order_issue" : "");
  const [orderId, setOrderId] = useState(defaultOrderId ?? "");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const local: FieldErrors = {};
    if (!category) local.category = "Choose what it is about.";
    if (subject.trim().length < 3) local.subject = "Please add a short subject.";
    if (body.trim().length < 5) local.body = "Please write a few words.";
    setErrors(local);
    setError(null);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      const { ticket } = await api<{ ticket: { id: string } }>("POST", "/api/v1/me/support", {
        category,
        subject: subject.trim(),
        body: body.trim(),
        orderId: orderId || null,
      });
      router.push(`/account/support/${ticket.id}`);
    } catch (err) {
      setError((err as ApiError).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="What is it about?"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          error={errors.category}
        >
          <option value="" disabled>
            Choose one
          </option>
          {categories.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </Select>
        <Select
          label="Order (optional)"
          value={orderId}
          onChange={(e) => setOrderId(e.target.value)}
          hint={orders.length ? undefined : "You have no orders yet."}
        >
          <option value="">Not about an order</option>
          {orders.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </Select>
      </div>
      <Input
        label="Subject"
        maxLength={120}
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
        error={errors.subject}
      />
      <Textarea
        label="Message"
        maxLength={4000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        error={errors.body}
        hint="Please do not include card numbers, PINs or passwords."
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={busy}>
          Send message
        </Button>
        <p aria-live="polite" className="text-body-sm text-danger-600 empty:hidden">
          {error}
        </p>
      </div>
    </form>
  );
}

/** Answer box under a conversation. `endpoint` is the customer's or staff's messages URL. */
export function ReplyForm({
  endpoint,
  label = "Your reply",
  submitLabel = "Send reply",
  allowInternal = false,
}: {
  endpoint: string;
  label?: string;
  submitLabel?: string;
  allowInternal?: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (body.trim().length < 5) {
      setError("Please write a few words.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api("POST", endpoint, allowInternal ? { body: body.trim(), internal } : { body: body.trim() });
      setBody("");
      setInternal(false);
      router.refresh();
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <Textarea
        label={label}
        rows={4}
        maxLength={4000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        error={error ?? undefined}
      />
      {allowInternal ? (
        <label className="flex min-h-11 items-center gap-2 text-body-sm">
          <input
            type="checkbox"
            checked={internal}
            onChange={(e) => setInternal(e.target.checked)}
            className="size-5 accent-green-700"
          />
          Internal note (the customer does not see it)
        </label>
      ) : null}
      <Button type="submit" loading={busy}>
        {internal ? "Add note" : submitLabel}
      </Button>
    </form>
  );
}
