"use client";

import { Navigation } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { MapConfig } from "@/components/maps/google-maps";
import { type MapMarker, MapView } from "@/components/maps/map-view";
import { api } from "./api";

type Tracking =
  | { live: false; reason: "not_on_the_way" | "no_position_yet" }
  | {
      live: boolean;
      lat: number;
      lng: number;
      accuracyM: number | null;
      ageSeconds: number;
      distanceM: number | null;
      destination: { lat: number; lng: number } | null;
    };

const POLL_MS = 15_000;

function ago(s: number) {
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  return `${m} min ago`;
}
function away(m: number) {
  return m < 1000 ? `${Math.max(50, Math.round(m / 50) * 50)} m` : `${(m / 1000).toFixed(1)} km`;
}

/** Where the rider is, refreshed every few seconds while the order is on the way. */
export function LiveTracking({ orderId, map }: { orderId: string; map: MapConfig }) {
  const [t, setT] = useState<Tracking | null>(null);

  useEffect(() => {
    let stop = false;
    const tick = () =>
      api<{ tracking: Tracking }>("GET", `/api/v1/me/orders/${orderId}/tracking`)
        .then((r) => !stop && setT(r.tracking))
        .catch(() => {});
    tick();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") tick();
    }, POLL_MS);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [orderId]);

  const markers = useMemo<MapMarker[]>(() => {
    if (!t || !("lat" in t)) return [];
    const list: MapMarker[] = [
      { key: "rider", position: { lat: t.lat, lng: t.lng }, title: "Your rider", tone: "accent" },
    ];
    if (t.destination)
      list.push({ key: "home", position: t.destination, title: "Delivery address", tone: "brand" });
    return list;
  }, [t]);

  if (t && !("lat" in t) && t.reason === "not_on_the_way") return null;
  if (!t || !("lat" in t)) {
    return (
      <p role="status" className="flex items-center gap-2 text-body-sm text-ink-600">
        <Navigation className="size-4 text-green-700" aria-hidden /> Waiting for your rider&apos;s location…
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <p role="status" aria-live="polite" className="flex items-center gap-2 text-body-sm">
        <Navigation className="size-4 text-green-700" aria-hidden />
        <span>
          {t.distanceM !== null ? (
            <>
              Your rider is about <span className="font-medium tabular-nums">{away(t.distanceM)}</span> away
            </>
          ) : (
            "Your rider is on the way"
          )}
          <span className="text-ink-600">
            {" "}
            · {t.live ? "updated" : "last seen"} {ago(t.ageSeconds)}
          </span>
        </span>
      </p>
      {map ? (
        <MapView config={map} markers={markers} label="Map with your rider and your address" />
      ) : (
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${t.lat},${t.lng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center text-body-sm font-medium text-green-800 underline"
        >
          See the rider on Google Maps
        </a>
      )}
    </div>
  );
}
