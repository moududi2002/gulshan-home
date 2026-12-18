import type { MapConfig } from "@/components/maps/google-maps";
import { serverEnv } from "../env";

/** Browser map settings from the environment, read at request time (no rebuild to change them). */
export function mapConfig(): MapConfig {
  const env = serverEnv();
  if (!env.GOOGLE_MAPS_BROWSER_KEY) return null;
  const [lat, lng] = env.MAP_DEFAULT_CENTER?.split(",").map(Number) ?? [];
  return {
    apiKey: env.GOOGLE_MAPS_BROWSER_KEY,
    mapId: env.GOOGLE_MAPS_MAP_ID ?? "DEMO_MAP_ID",
    center: lat != null && lng != null ? { lat, lng } : null,
  };
}
