"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { type ApiError, api } from "@/components/shop/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, run };
}

const Err = ({ e }: { e: string | null }) => (
  <p aria-live="polite" className="text-body-sm text-danger-600 empty:hidden">
    {e}
  </p>
);

/** Accept or turn down a new request. */
export function RequestAnswer({ id }: { id: string }) {
  const { busy, error, run } = useAction();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <Button
          size="lg"
          loading={busy === "accept"}
          onClick={() => run("accept", () => api("POST", `/api/v1/store/sourcing-requests/${id}/accept`, {}))}
        >
          Accept order
        </Button>
        {!rejecting ? (
          <Button size="lg" variant="secondary" onClick={() => setRejecting(true)}>
            Can&apos;t do it
          </Button>
        ) : (
          <>
            <Input
              className="min-w-56 flex-1"
              label="Why not?"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Button
              size="lg"
              variant="danger"
              loading={busy === "reject"}
              disabled={reason.trim().length < 3}
              onClick={() =>
                run("reject", () =>
                  api("POST", `/api/v1/store/sourcing-requests/${id}/reject`, { reason: reason.trim() }),
                )
              }
            >
              Turn down
            </Button>
          </>
        )}
      </div>
      <Err e={error} />
    </div>
  );
}

/** Picked / not found for one line; weighed items ask for the actual weight. */
export function PickLine({
  itemId,
  weighed,
  estimatedG,
}: {
  itemId: string;
  weighed: boolean;
  estimatedG: number | null;
}) {
  const { busy, error, run } = useAction();
  const [grams, setGrams] = useState(estimatedG ? String(estimatedG) : "");
  const g = Number(grams);
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-end gap-2">
        {weighed ? (
          <Input
            className="w-32"
            label="Weight"
            suffix="g"
            inputMode="numeric"
            value={grams}
            onChange={(e) => setGrams(e.target.value.replace(/\D/g, ""))}
          />
        ) : null}
        <Button
          loading={busy === "picked"}
          disabled={busy !== null || (weighed && !(g > 0))}
          onClick={() =>
            run("picked", () =>
              api(
                "POST",
                `/api/v1/store/order-items/${itemId}/pick`,
                weighed ? { result: "picked", finalWeightG: g } : { result: "picked" },
              ),
            )
          }
        >
          Picked
        </Button>
        <Button
          variant="secondary"
          loading={busy === "nf"}
          disabled={busy !== null}
          onClick={() =>
            run("nf", () => api("POST", `/api/v1/store/order-items/${itemId}/pick`, { result: "not_found" }))
          }
        >
          Not available
        </Button>
      </div>
      <Err e={error} />
    </div>
  );
}

/** Hand-over: how many bags are ready for the rider. */
export function MarkReady({ id }: { id: string }) {
  const { busy, error, run } = useAction();
  const [bags, setBags] = useState(1);
  return (
    <div className="space-y-2">
      <div className="flex items-end gap-2">
        <Input
          className="w-28"
          label="Bags"
          inputMode="numeric"
          value={String(bags)}
          onChange={(e) => setBags(Math.max(1, Math.min(50, Number(e.target.value.replace(/\D/g, "")) || 1)))}
        />
        <Button
          size="lg"
          loading={busy === "ready"}
          onClick={() =>
            run("ready", () => api("POST", `/api/v1/store/sourcing-requests/${id}/ready`, { bagCount: bags }))
          }
        >
          Ready for rider
        </Button>
      </div>
      <Err e={error} />
    </div>
  );
}
