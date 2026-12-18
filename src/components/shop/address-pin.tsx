"use client";

import { Crosshair, MapPin } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import type { LatLng, MapConfig } from "@/components/maps/google-maps";
import { MapView } from "@/components/maps/map-view";
import { Button } from "@/components/ui/button";
import { api } from "./api";

/**
 * Optional map pin for a delivery address: "use my location" works on any phone, and with
 * Google Maps configured the customer can tap or drag the pin. The server checks the pin is
 * inside the area when the area has a drawn boundary; here we only warn early.
 */
export function AddressPin({
  map,
  zoneCode,
  value,
  onChange,
}: {
  map: MapConfig;
  zoneCode: string;
  value: LatLng | null;
  onChange: (p: LatLng | null) => void;
}) {
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const pick = useCallback(
    async (p: LatLng) => {
      onChange(p);
      setNote(null);
      const r = await api<{ zone: { code: string; nameEn: string } | null }>(
        "GET",
        `/api/v1/zones/locate?lat=${p.lat}&lng=${p.lng}`,
      ).catch(() => null);
      if (r?.zone && r.zone.code !== zoneCode)
        setNote(`This pin is in ${r.zone.nameEn}, not your chosen area.`);
    },
    [onChange, zoneCode],
  );

  function locate() {
    if (!("geolocation" in navigator)) {
      setNote("This device cannot share its location.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        void pick({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      (err) => {
        setLocating(false);
        setNote(
          err.code === err.PERMISSION_DENIED
            ? "Location is blocked. Allow it in your browser, or place the pin on the map."
            : "Could not find your location. Try again outside or place the pin on the map.",
        );
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 },
    );
  }

  const markers = useMemo(
    () => (value ? [{ key: "pin", position: value, title: "Delivery pin", tone: "brand" as const }] : []),
    [value],
  );

  return (
    <div className="space-y-2 sm:col-span-2">
      <p className="text-body-sm font-medium">Map pin (optional, helps the rider find you)</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" loading={locating} onClick={locate}>
          <Crosshair aria-hidden /> Use my current location
        </Button>
        {value ? (
          <>
            <span className="flex items-center gap-1 text-body-sm text-ink-600">
              <MapPin className="size-4 text-green-700" aria-hidden /> Pin set
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
              Remove pin
            </Button>
          </>
        ) : null}
      </div>
      {map ? (
        <MapView config={map} markers={markers} onPick={pick} label="Map: tap to place your delivery pin" />
      ) : null}
      {map ? <p className="text-caption text-ink-600">Tap the map or drag the pin to your gate.</p> : null}
      <p aria-live="polite" className="text-body-sm text-danger-600 empty:hidden">
        {note}
      </p>
    </div>
  );
}
