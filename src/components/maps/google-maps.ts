"use client";

/**
 * Loads the Google Maps JavaScript API once, without an extra npm package, using Google's
 * documented script URL with `loading=async` and a callback. The browser key is public by
 * design: restrict it in Google Cloud to this site's domain (HTTP referrers) and to the
 * Maps JavaScript API only.
 *
 * Only the few classes we use are typed here (no @types dependency).
 */

export type LatLng = { lat: number; lng: number };

export interface GMap {
  setCenter(p: LatLng): void;
  panTo(p: LatLng): void;
  setZoom(z: number): void;
  fitBounds(b: GLatLngBounds, padding?: number): void;
  addListener(
    event: string,
    fn: (e: { latLng?: { lat(): number; lng(): number } }) => void,
  ): { remove(): void };
}
export interface GMarker {
  position: LatLng | null;
  map: GMap | null;
  addListener(event: string, fn: () => void): { remove(): void };
}
export interface GLatLngBounds {
  extend(p: LatLng): void;
}
export interface GoogleMapsApi {
  Map: new (el: HTMLElement, opts: Record<string, unknown>) => GMap;
  LatLngBounds: new () => GLatLngBounds;
  marker: {
    AdvancedMarkerElement: new (opts: Record<string, unknown>) => GMarker & { gmpDraggable?: boolean };
    PinElement: new (opts: Record<string, unknown>) => HTMLElement;
  };
}

declare global {
  interface Window {
    google?: { maps: { importLibrary(name: string): Promise<unknown> } };
    __ghMapsReady?: () => void;
    /** Google calls this global when the key is invalid or not allowed on this domain. */
    gm_authFailure?: () => void;
  }
}

let loading: Promise<GoogleMapsApi> | null = null;
const authFailureListeners = new Set<() => void>();
let authFailed = false;

/**
 * Calls fn when Google rejects the key (wrong key, domain not allowed, billing off). Google
 * otherwise draws its own "Oops! Something went wrong" box over the map.
 */
export function onMapsAuthFailure(fn: () => void): () => void {
  if (authFailed) {
    fn();
    return () => {};
  }
  authFailureListeners.add(fn);
  window.gm_authFailure = () => {
    authFailed = true;
    for (const l of authFailureListeners) l();
  };
  return () => authFailureListeners.delete(fn);
}

export function loadGoogleMaps(apiKey: string): Promise<GoogleMapsApi> {
  if (loading) return loading;
  loading = new Promise<void>((resolve, reject) => {
    if (window.google?.maps?.importLibrary) return resolve();
    window.__ghMapsReady = () => resolve();
    const s = document.createElement("script");
    const params = new URLSearchParams({
      key: apiKey,
      v: "weekly",
      loading: "async",
      callback: "__ghMapsReady",
    });
    s.src = `https://maps.googleapis.com/maps/api/js?${params}`;
    s.async = true;
    s.onerror = () => {
      loading = null;
      reject(new Error("Google Maps could not load"));
    };
    document.head.appendChild(s);
  }).then(async () => {
    const g = window.google!.maps;
    const [maps, marker] = await Promise.all([g.importLibrary("maps"), g.importLibrary("marker")]);
    const core = (await g.importLibrary("core")) as { LatLngBounds: GoogleMapsApi["LatLngBounds"] };
    return {
      Map: (maps as { Map: GoogleMapsApi["Map"] }).Map,
      LatLngBounds: core.LatLngBounds,
      marker: marker as GoogleMapsApi["marker"],
    };
  });
  return loading;
}

/** What the server passes to map components (null = maps are not configured). */
export type MapConfig = { apiKey: string; mapId: string; center: LatLng | null } | null;
