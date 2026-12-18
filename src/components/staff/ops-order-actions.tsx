"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { type ApiError, api } from "@/components/shop/api";
import { STATUS_LABEL, type OrderStatusName } from "@/components/shop/order-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatPaisa } from "@/lib/money";

/** Runs one API write, then reloads the screen's server data. Errors stay next to the button. */
function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run(key: string, fn: () => Promise<unknown>, after?: () => void) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      after?.();
      router.refresh();
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, run };
}

function ErrorText({ error }: { error: string | null }) {
  return (
    <p aria-live="polite" className="text-body-sm text-danger-600 empty:hidden">
      {error}
    </p>
  );
}

const MOVE_LABEL: Partial<Record<OrderStatusName, string>> = {
  confirmed: "Confirm order",
  sourcing: "Send to stores",
  availability_confirmed: "All items collected",
  packed: "Mark packed",
  out_for_delivery: "Send out again",
  returned: "Mark returned",
  awaiting_customer_approval: "Ask customer",
};

/** Next-status buttons (cancel asks for a reason). Uses the order version to avoid double moves. */
export function OrderMoves({
  orderId,
  version,
  moves,
}: {
  orderId: string;
  version: number;
  moves: OrderStatusName[];
}) {
  const { busy, error, run } = useAction();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const move = (to: OrderStatusName, why?: string) =>
    run(to, () =>
      api("POST", `/api/v1/ops/orders/${orderId}/transition`, {
        to,
        expectedVersion: version,
        reason: why ?? null,
      }),
    );

  if (moves.length === 0)
    return <p className="text-body-sm text-ink-600">No manual step needed right now.</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {moves
          .filter((m) => m !== "cancelled")
          .map((m) => (
            <Button key={m} size="sm" loading={busy === m} disabled={busy !== null} onClick={() => move(m)}>
              {MOVE_LABEL[m] ?? STATUS_LABEL[m]}
            </Button>
          ))}
        {moves.includes("cancelled") && !cancelling ? (
          <Button size="sm" variant="secondary" onClick={() => setCancelling(true)}>
            Cancel order
          </Button>
        ) : null}
      </div>
      {cancelling ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void move("cancelled", reason.trim());
          }}
        >
          <Input
            className="min-w-60 flex-1"
            label="Why is it cancelled?"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            variant="danger"
            loading={busy === "cancelled"}
            disabled={reason.trim().length < 3}
          >
            Cancel order
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setCancelling(false)}>
            Back
          </Button>
        </form>
      ) : null}
      <ErrorText error={error} />
    </div>
  );
}

type Rider = { userId: string; name: string | null; status: string; active: number };

/** Loads the area's riders and assigns one (a new delivery code goes to the customer). */
export function AssignRider({ orderId, zoneId }: { orderId: string; zoneId: string }) {
  const { busy, error, run } = useAction();
  const [riders, setRiders] = useState<Rider[] | null>(null);
  const [riderId, setRiderId] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);

  async function load() {
    setLoadError(null);
    try {
      const r = await api<{ items: Rider[] }>("GET", `/api/v1/ops/riders?zoneId=${zoneId}`);
      setRiders(r.items);
      setRiderId(r.items.find((x) => x.status === "available")?.userId ?? "");
    } catch (err) {
      setLoadError((err as ApiError).message);
    }
  }

  if (!riders)
    return (
      <div className="space-y-2">
        <Button size="sm" onClick={load}>
          Choose a rider
        </Button>
        <ErrorText error={loadError} />
      </div>
    );
  if (riders.length === 0)
    return <p className="text-body-sm text-ink-600">No riders are set up for this area.</p>;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-60 flex-1 flex-col gap-1.5 text-body-sm font-medium">
          Rider
          <select
            value={riderId}
            onChange={(e) => setRiderId(e.target.value)}
            className="h-11 rounded-sm border border-stone-200 bg-white px-3 text-body"
          >
            <option value="">Choose…</option>
            {riders.map((r) => (
              <option key={r.userId} value={r.userId}>
                {r.name ?? "Rider"} · {r.status.replace("_", " ")} · {r.active} active
              </option>
            ))}
          </select>
        </label>
        <Button
          size="sm"
          loading={busy === "assign"}
          disabled={!riderId}
          onClick={() =>
            run("assign", () => api("POST", `/api/v1/ops/orders/${orderId}/assign-rider`, { riderId }))
          }
        >
          Assign rider
        </Button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}

type SearchVariant = { id: string; label: string; pricePaisa: number; available: boolean | null };
type SearchProduct = { id: string; nameEn: string; variants: SearchVariant[] };

/** Per-line tools: leave the item out, propose a replacement, or report a higher shop price. */
export function LineTools({
  itemId,
  zoneCode,
  quantity,
}: {
  itemId: string;
  zoneCode: string;
  quantity: number;
}) {
  const { busy, error, run } = useAction();
  const [mode, setMode] = useState<null | "remove" | "replace" | "price">(null);
  const [reason, setReason] = useState("");
  const [price, setPrice] = useState("");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchProduct[] | null>(null);
  const [qty, setQty] = useState(quantity);
  const close = () => setMode(null);

  async function search(e: FormEvent) {
    e.preventDefault();
    const r = await api<{ items: SearchProduct[] }>(
      "GET",
      `/api/v1/catalog/products?q=${encodeURIComponent(q.trim())}&zone=${zoneCode}&limit=8`,
    ).catch(() => ({ items: [] }));
    setResults(r.items);
  }

  if (!mode)
    return (
      <div className="flex flex-wrap gap-1">
        <Button size="sm" variant="ghost" onClick={() => setMode("replace")}>
          Suggest replacement
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setMode("price")}>
          Price went up
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setMode("remove")}>
          Leave out
        </Button>
      </div>
    );

  return (
    <div className="mt-2 space-y-2 rounded-md border border-stone-200 bg-stone-100 p-3">
      {mode === "remove" ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              "remove",
              () => api("POST", `/api/v1/ops/order-items/${itemId}/remove`, { reason: reason.trim() }),
              close,
            );
          }}
        >
          <Input
            className="min-w-56 flex-1"
            label="Reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            variant="danger"
            loading={busy === "remove"}
            disabled={reason.trim().length < 3}
          >
            Leave out item
          </Button>
        </form>
      ) : null}
      {mode === "price" ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              "price",
              () =>
                api("POST", `/api/v1/ops/order-items/${itemId}/substitutions`, {
                  kind: "price_change",
                  unitPricePaisa: Math.round(Number(price) * 100),
                }),
              close,
            );
          }}
        >
          <Input
            className="w-48"
            label="New price per unit"
            prefix="৳"
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))}
          />
          <Button type="submit" size="sm" loading={busy === "price"} disabled={!(Number(price) > 0)}>
            Ask customer
          </Button>
        </form>
      ) : null}
      {mode === "replace" ? (
        <div className="space-y-2">
          <form onSubmit={search} className="flex flex-wrap items-end gap-2">
            <Input
              className="min-w-56 flex-1"
              label="Search replacement"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Input
              className="w-24"
              label="Quantity"
              inputMode="numeric"
              value={String(qty)}
              onChange={(e) => setQty(Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1))}
            />
            <Button type="submit" size="sm" variant="secondary" disabled={q.trim().length < 2}>
              Search
            </Button>
          </form>
          {results?.length === 0 ? <p className="text-body-sm text-ink-600">Nothing found.</p> : null}
          <ul className="space-y-1">
            {results?.flatMap((p) =>
              p.variants.map((v) => (
                <li
                  key={v.id}
                  className="flex items-center justify-between gap-2 rounded-sm bg-white px-3 py-2 text-body-sm"
                >
                  <span>
                    {p.nameEn} · {v.label} · {formatPaisa(v.pricePaisa)}
                    {v.available === false ? (
                      <span className="ml-1 text-danger-600">(out of stock)</span>
                    ) : null}
                  </span>
                  <Button
                    size="sm"
                    loading={busy === v.id}
                    disabled={busy !== null}
                    onClick={() =>
                      run(
                        v.id,
                        () =>
                          api("POST", `/api/v1/ops/order-items/${itemId}/substitutions`, {
                            kind: "replacement",
                            variantId: v.id,
                            quantity: qty,
                          }),
                        close,
                      )
                    }
                  >
                    Propose
                  </Button>
                </li>
              )),
            )}
          </ul>
        </div>
      ) : null}
      <div className="flex items-center justify-between">
        <ErrorText error={error} />
        <Button size="sm" variant="ghost" onClick={close}>
          Close
        </Button>
      </div>
    </div>
  );
}

/** Records the customer's answer given on the phone (a note is required). */
export function DecideOnBehalf({ substitutionId }: { substitutionId: string }) {
  const { busy, error, run } = useAction();
  const [note, setNote] = useState("");
  const decide = (accept: boolean) =>
    run(accept ? "yes" : "no", () =>
      api("POST", `/api/v1/ops/substitutions/${substitutionId}/decision`, { accept, note: note.trim() }),
    );
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <Input
          className="min-w-56 flex-1"
          label="Customer's answer by phone"
          placeholder="e.g. Called 3:10 pm, said yes"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <Button
          size="sm"
          loading={busy === "yes"}
          disabled={note.trim().length < 3 || busy !== null}
          onClick={() => decide(true)}
        >
          Accepted
        </Button>
        <Button
          size="sm"
          variant="secondary"
          loading={busy === "no"}
          disabled={note.trim().length < 3 || busy !== null}
          onClick={() => decide(false)}
        >
          Declined
        </Button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}

/** Opens a refund request. Above the policy threshold it waits for a manager's approval. */
export function RefundForm({ orderId, maxPaisa }: { orderId: string; maxPaisa: number }) {
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const paisa = Math.round(Number(amount) * 100);
  if (!open)
    return (
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Start a refund
      </Button>
    );
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          "refund",
          () =>
            api("POST", `/api/v1/ops/orders/${orderId}/refunds`, {
              amountPaisa: paisa,
              reason: reason.trim(),
              idempotencyKey: key,
            }),
          () => {
            setOpen(false);
            setAmount("");
            setReason("");
            setKey(crypto.randomUUID());
          },
        );
      }}
    >
      <Input
        label="Amount"
        prefix="৳"
        inputMode="decimal"
        hint={`Up to ${formatPaisa(maxPaisa)}`}
        value={amount}
        onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
      />
      <Input label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="flex gap-2">
        <Button
          type="submit"
          size="sm"
          loading={busy === "refund"}
          disabled={!(paisa > 0 && paisa <= maxPaisa) || reason.trim().length < 3}
        >
          Request refund
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}

export function RefundActions({
  refundId,
  status,
  canApprove,
  provider,
}: {
  refundId: string;
  status: string;
  canApprove: boolean;
  provider: string;
}) {
  const { busy, error, run } = useAction();
  const [reference, setReference] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  return (
    <div className="space-y-2">
      {status === "requested" && canApprove ? (
        <div className="flex flex-wrap items-end gap-2">
          <Button
            size="sm"
            loading={busy === "approve"}
            onClick={() => run("approve", () => api("POST", `/api/v1/ops/refunds/${refundId}/approve`, {}))}
          >
            Approve
          </Button>
          <Input
            className="min-w-48 flex-1"
            label="Reject reason"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
          />
          <Button
            size="sm"
            variant="secondary"
            loading={busy === "reject"}
            disabled={rejectReason.trim().length < 3}
            onClick={() =>
              run("reject", () =>
                api("POST", `/api/v1/ops/refunds/${refundId}/reject`, { reason: rejectReason.trim() }),
              )
            }
          >
            Reject
          </Button>
        </div>
      ) : null}
      {status === "approved" ? (
        provider === "cod" || provider === "paystation" ? (
          <div className="flex flex-wrap items-end gap-2">
            <Input
              className="min-w-48 flex-1"
              label={
                provider === "paystation"
                  ? "Refund reference from the PayStation merchant panel"
                  : "Cash receipt or transfer reference"
              }
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
            <Button
              size="sm"
              loading={busy === "complete"}
              disabled={reference.trim().length < 3}
              onClick={() =>
                run("complete", () =>
                  api("POST", `/api/v1/ops/refunds/${refundId}/complete`, { reference: reference.trim() }),
                )
              }
            >
              Mark paid back
            </Button>
          </div>
        ) : (
          <p className="text-body-sm text-ink-600">
            This gateway has no refund connection. Send the money back from its merchant panel first.
          </p>
        )
      ) : null}
      <ErrorText error={error} />
    </div>
  );
}

export function ReconcileCod({ id }: { id: string }) {
  const { busy, error, run } = useAction();
  const [note, setNote] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <Button
          size="sm"
          loading={busy === "ok"}
          onClick={() => run("ok", () => api("POST", `/api/v1/ops/cod-collections/${id}/reconcile`, {}))}
        >
          Cash received
        </Button>
        <Input
          className="min-w-48 flex-1"
          label="Problem (if any)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <Button
          size="sm"
          variant="secondary"
          loading={busy === "dispute"}
          disabled={note.trim().length < 3}
          onClick={() =>
            run("dispute", () =>
              api("POST", `/api/v1/ops/cod-collections/${id}/reconcile`, {
                dispute: true,
                discrepancyReason: note.trim(),
              }),
            )
          }
        >
          Report problem
        </Button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}
