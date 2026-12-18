import { MapPin } from "lucide-react";
import Link from "next/link";

/** Shown above product lists until the customer picks an area (availability depends on it). */
export function AreaNotice({ zoneName }: { zoneName: string | null }) {
  if (zoneName)
    return (
      <p className="flex items-center gap-2 text-body-sm text-ink-600">
        <MapPin className="size-4 text-green-700" aria-hidden="true" />
        Showing what we can deliver to <span className="font-medium text-ink-900">{zoneName}</span>.
        <Link href="/delivery-area" className="font-medium text-green-700 underline-offset-4 hover:underline">
          Change
        </Link>
      </p>
    );
  return (
    <p className="flex flex-wrap items-center gap-2 rounded-md bg-saffron-100 px-3 py-2 text-body-sm text-ink-900">
      <MapPin className="size-4 text-saffron-700" aria-hidden="true" />
      Choose your delivery area to see what is in stock near you.
      <Link href="/delivery-area" className="font-medium text-green-700 underline-offset-4 hover:underline">
        Choose area
      </Link>
    </p>
  );
}
