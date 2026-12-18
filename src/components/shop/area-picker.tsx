"use client";

import { Check, LocateFixed, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { cartRequest, useCart } from "./cart-context";

type Zone = { code: string; nameEn: string; nameBn: string; hasBoundary: boolean };

/** Choose a delivery area by name, or by the phone's location where the area has a boundary. */
export function AreaPicker({ zones }: { zones: Zone[] }) {
  const { cart, replace } = useCart();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  async function choose(code: string) {
    setBusy(code);
    setMessage(null);
    try {
      replace(await cartRequest("PUT", "/api/v1/cart", { zone: code }));
      const z = zones.find((x) => x.code === code);
      setMessage({
        tone: "ok",
        text: `Delivering to ${z?.nameEn}. Prices and stock now show for your area.`,
      });
      router.refresh();
    } catch (e) {
      setMessage({ tone: "error", text: e instanceof Error ? e.message : "Could not save your area." });
    } finally {
      setBusy(null);
    }
  }

  function locate() {
    if (!("geolocation" in navigator)) {
      setMessage({ tone: "error", text: "Your browser cannot share its location. Choose your area below." });
      return;
    }
    setBusy("locate");
    setMessage(null);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const res = await fetch(`/api/v1/zones/locate?lat=${coords.latitude}&lng=${coords.longitude}`);
          const data = await res.json();
          if (!res.ok) throw new Error(data?.error?.message ?? "Could not check your location.");
          if (data.zone) await choose(data.zone.code);
          else
            setMessage({
              tone: "error",
              text: "Your location is outside our delivery areas for now. We hope to reach you soon.",
            });
        } catch (e) {
          setMessage({
            tone: "error",
            text: e instanceof Error ? e.message : "Could not check your location.",
          });
        } finally {
          setBusy(null);
        }
      },
      () => {
        setBusy(null);
        setMessage({ tone: "error", text: "Location was not shared. Choose your area below." });
      },
      { timeout: 10_000, maximumAge: 300_000 },
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {zones.some((z) => z.hasBoundary) ? (
        <Button variant="secondary" onClick={locate} loading={busy === "locate"} className="self-start">
          <LocateFixed className="size-4" aria-hidden="true" />
          Use my location
        </Button>
      ) : null}
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Delivery areas">
        {zones.map((z) => {
          const current = cart.zone?.code === z.code;
          return (
            <li key={z.code}>
              <button
                type="button"
                onClick={() => choose(z.code)}
                disabled={busy !== null}
                aria-pressed={current}
                className={cn(
                  "flex min-h-20 w-full items-center justify-between gap-3 rounded-lg border bg-white p-4 text-left transition-colors duration-120",
                  current ? "border-green-700 bg-green-50" : "border-stone-200 hover:border-green-300",
                  "disabled:opacity-60",
                )}
              >
                <span className="flex items-center gap-3">
                  <MapPin className="size-5 text-green-700" aria-hidden="true" />
                  <span className="flex flex-col">
                    <span className="text-body font-medium text-ink-900">{z.nameEn}</span>
                    <span lang="bn" className="text-body-sm text-ink-600">
                      {z.nameBn}
                    </span>
                  </span>
                </span>
                {current ? <Check className="size-5 text-green-700" aria-label="Selected" /> : null}
              </button>
            </li>
          );
        })}
      </ul>
      <p
        role="status"
        className={cn(
          "min-h-6 text-body-sm",
          message?.tone === "error" ? "text-danger-600" : "text-green-800",
        )}
      >
        {message?.text}
      </p>
    </div>
  );
}
