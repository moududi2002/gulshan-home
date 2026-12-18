"use client";

import { MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { type ApiError, api } from "@/components/shop/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatPaisa } from "@/lib/money";
import { cn } from "@/lib/utils";

const noSubscribe = () => () => {};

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
const big = "h-14 w-full text-body";

export function ShiftToggle({ status }: { status: string }) {
  const { busy, error, run } = useAction();
  const onShift = status === "available" || status === "on_task";
  return (
    <div className="space-y-1">
      <Button
        variant={onShift ? "secondary" : "primary"}
        className={big}
        loading={busy === "shift"}
        disabled={status === "on_task" || status === "suspended"}
        onClick={() =>
          run("shift", () =>
            api("POST", "/api/v1/rider/availability", { status: onShift ? "offline" : "available" }),
          )
        }
      >
        {status === "on_task" ? "On a delivery" : onShift ? "End shift" : "Start shift"}
      </Button>
      <Err e={error} />
    </div>
  );
}

const FAIL_REASONS = [
  { value: "customer_unreachable", label: "Customer not reachable" },
  { value: "wrong_address", label: "Wrong address" },
  { value: "refused", label: "Customer refused" },
  { value: "other", label: "Other" },
] as const;

/** The one next action for an assignment, sized for one-handed use outdoors. */
export function AssignmentAction({
  id,
  status,
  collectPaisa,
}: {
  id: string;
  status: string;
  collectPaisa: number;
}) {
  const { busy, error, run } = useAction();
  const [code, setCode] = useState("");
  const [cash, setCash] = useState(String(collectPaisa / 100));
  const [failing, setFailing] = useState(false);
  const [reason, setReason] = useState<string>("customer_unreachable");
  const [note, setNote] = useState("");
  const post = (path: string, body: unknown = {}) =>
    api("POST", `/api/v1/rider/assignments/${id}/${path}`, body);

  if (status === "assigned")
    return (
      <div className="space-y-1">
        <Button className={big} loading={busy === "a"} onClick={() => run("a", () => post("accept"))}>
          Accept delivery
        </Button>
        <Err e={error} />
      </div>
    );
  if (status === "accepted")
    return (
      <div className="space-y-1">
        <Button className={big} loading={busy === "p"} onClick={() => run("p", () => post("pickup"))}>
          I have the bags
        </Button>
        <Err e={error} />
      </div>
    );
  if (status === "picked_up")
    return (
      <div className="space-y-1">
        <Button className={big} loading={busy === "s"} onClick={() => run("s", () => post("start"))}>
          Start delivery
        </Button>
        <Err e={error} />
      </div>
    );
  if (status !== "out_for_delivery") return null;

  const cashPaisa = Math.round(Number(cash) * 100);
  return (
    <div className="space-y-3">
      {!failing ? (
        <>
          <Input
            label="Customer's 4-digit code"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
            hint="The customer sees this code in their order page."
          />
          {collectPaisa > 0 ? (
            <Input
              label="Cash collected"
              prefix="৳"
              inputMode="decimal"
              value={cash}
              onChange={(e) => setCash(e.target.value.replace(/[^\d.]/g, ""))}
              hint={`Order total ${formatPaisa(collectPaisa)}`}
            />
          ) : null}
          <Button
            className={big}
            loading={busy === "d"}
            disabled={code.length !== 4 || (collectPaisa > 0 && !(cashPaisa >= 0))}
            onClick={() =>
              run("d", () =>
                post("deliver", collectPaisa > 0 ? { code, collectedPaisa: cashPaisa } : { code }),
              )
            }
          >
            Delivered
          </Button>
          <Button variant="ghost" className="w-full" onClick={() => setFailing(true)}>
            Couldn&apos;t deliver
          </Button>
        </>
      ) : (
        <>
          <fieldset className="space-y-2">
            <legend className="text-body-sm font-medium">What happened?</legend>
            {FAIL_REASONS.map((r) => (
              <label
                key={r.value}
                className="flex min-h-12 items-center gap-3 rounded-md border border-stone-200 px-3"
              >
                <input
                  type="radio"
                  name={`fail-${id}`}
                  className="size-5 accent-green-700"
                  checked={reason === r.value}
                  onChange={() => setReason(r.value)}
                />
                {r.label}
              </label>
            ))}
          </fieldset>
          <Input label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button
            variant="danger"
            className={big}
            loading={busy === "f"}
            onClick={() =>
              run("f", () =>
                post("fail", note.trim().length >= 3 ? { reason, note: note.trim() } : { reason }),
              )
            }
          >
            Report failed delivery
          </Button>
          <Button variant="ghost" className="w-full" onClick={() => setFailing(false)}>
            Back
          </Button>
        </>
      )}
      <Err e={error} />
    </div>
  );
}

/**
 * While the rider carries the bags, sends the phone's position every few seconds so the
 * customer can follow the delivery. Stops by itself when the delivery ends (unmounted).
 */
export function LocationSharing({
  assignmentId,
  intervalSeconds,
}: {
  assignmentId: string;
  intervalSeconds: number;
}) {
  // Read on the client only: Node also has a `navigator` (without geolocation), so checking it
  // during render would make the server and browser disagree.
  const supported = useSyncExternalStore(
    noSubscribe,
    () => "geolocation" in navigator,
    () => true,
  );
  const [watchState, setState] = useState<"starting" | "on" | "denied" | "unavailable">("starting");
  const state = supported ? watchState : "unavailable";
  const [lastSent, setLastSent] = useState<number | null>(null);

  useEffect(() => {
    if (!("geolocation" in navigator)) return;
    let lastPost = 0;
    let stopped = false;
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        setState("on");
        const now = Date.now();
        if (now - lastPost < intervalSeconds * 1000) return;
        lastPost = now;
        api("POST", `/api/v1/rider/assignments/${assignmentId}/location`, {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyM: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
        })
          .then(() => !stopped && setLastSent(Date.now()))
          .catch(() => {
            // A missed point is fine; the next one follows in a few seconds.
          });
      },
      (err) => setState(err.code === err.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
    return () => {
      stopped = true;
      navigator.geolocation.clearWatch(id);
    };
  }, [assignmentId, intervalSeconds]);

  const text =
    state === "on"
      ? `Sharing your location with the customer${lastSent ? "" : " (starting)"}.`
      : state === "denied"
        ? "Location is blocked. Allow location for this site so the customer can follow the delivery."
        : state === "unavailable"
          ? "This phone cannot share its location right now."
          : "Turning on location sharing…";
  return (
    <p
      role="status"
      className={cn(
        "flex items-center gap-2 text-body-sm",
        state === "denied" || state === "unavailable" ? "text-danger-600" : "text-ink-600",
      )}
    >
      <MapPin className="size-4 shrink-0" aria-hidden /> {text}
    </p>
  );
}
