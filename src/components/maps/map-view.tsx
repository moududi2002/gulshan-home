"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  type GMap,
  type GMarker,
  type GoogleMapsApi,
  type LatLng,
  loadGoogleMaps,
  type MapConfig,
  onMapsAuthFailure,
} from "./google-maps";

export type MapMarker = { key: string; position: LatLng; title: string; tone: "brand" | "accent" };

/** Brand colours for pins (design tokens; Google needs literal colours). */
const TONE = {
  brand: { background: "#1F5D3A", borderColor: "#174A2E", glyphColor: "#FBF8F2" },
  accent: { background: "#E2A33B", borderColor: "#B9822A", glyphColor: "#1C1F1A" },
} as const;

/**
 * A Google map with a few pins. With `onPick`, a tap on the map (or dragging the first pin)
 * reports a new point. Without a configured key it renders nothing; callers show a fallback.
 */
export function MapView({
  config,
  markers,
  onPick,
  fallbackCenter,
  className,
  label,
}: {
  config: NonNullable<MapConfig>;
  markers: MapMarker[];
  onPick?: (p: LatLng) => void;
  fallbackCenter?: LatLng | null;
  className?: string;
  /** Accessible name of the map region. */
  label: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<GoogleMapsApi | null>(null);
  const map = useRef<GMap | null>(null);
  const pins = useRef(new Map<string, GMarker>());
  const pickRef = useRef(onPick);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    pickRef.current = onPick;
  }, [onPick]);

  const start = markers[0]?.position ?? fallbackCenter ?? config.center;

  useEffect(() => {
    let cancelled = false;
    const stopAuthWatch = onMapsAuthFailure(() => {
      if (!cancelled) setFailed(true);
    });
    loadGoogleMaps(config.apiKey)
      .then((g) => {
        if (cancelled || !el.current) return;
        api.current = g;
        map.current = new g.Map(el.current, {
          center: start ?? { lat: 0, lng: 0 },
          zoom: start ? 16 : 2,
          mapId: config.mapId,
          disableDefaultUI: true,
          zoomControl: true,
          gestureHandling: "cooperative",
          clickableIcons: false,
        });
        map.current.addListener("click", (e) => {
          if (e.latLng && pickRef.current) pickRef.current({ lat: e.latLng.lat(), lng: e.latLng.lng() });
        });
        setReady(true);
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      stopAuthWatch();
    };
    // The map is created once; markers and centre are synced below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.apiKey, config.mapId]);

  useEffect(() => {
    const g = api.current;
    const m = map.current;
    if (!ready || !g || !m) return;
    const seen = new Set<string>();
    for (const mk of markers) {
      seen.add(mk.key);
      let pin = pins.current.get(mk.key);
      if (!pin) {
        const glyph = new g.marker.PinElement({ ...TONE[mk.tone] });
        pin = new g.marker.AdvancedMarkerElement({
          map: m,
          position: mk.position,
          title: mk.title,
          content: glyph,
          gmpDraggable: !!onPick && mk === markers[0],
        });
        if (onPick && mk === markers[0]) {
          const p = pin;
          pin.addListener("dragend", () => {
            if (p.position && pickRef.current) pickRef.current(p.position);
          });
        }
        pins.current.set(mk.key, pin);
      } else {
        pin.position = mk.position;
      }
    }
    for (const [key, pin] of pins.current) {
      if (!seen.has(key)) {
        pin.map = null;
        pins.current.delete(key);
      }
    }
    if (markers.length >= 2) {
      const b = new g.LatLngBounds();
      for (const mk of markers) b.extend(mk.position);
      m.fitBounds(b, 48);
    } else if (markers.length === 1) {
      m.panTo(markers[0].position);
    }
  }, [ready, markers, onPick]);

  if (failed)
    return (
      <p className="rounded-md border border-stone-200 bg-white p-3 text-body-sm text-ink-600">
        The map could not load. You can still continue without it.
      </p>
    );
  return (
    <div
      ref={el}
      role="region"
      aria-label={label}
      className={cn("h-64 w-full overflow-hidden rounded-md border border-stone-200 bg-stone-100", className)}
    />
  );
}
