import { eq } from "drizzle-orm";
import { MapPin, Phone, Store } from "lucide-react";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { RefreshButton } from "@/components/staff/refresh-button";
import { AssignmentAction, LocationSharing, ShiftToggle } from "@/components/staff/rider-actions";
import { formatDay, formatWindow } from "@/lib/dhaka-time";
import { formatPaisa } from "@/lib/money";
import { deliveryPersonnel } from "@/server/db/schema";
import { listRiderAssignments } from "@/server/modules/delivery/delivery.service";
import { getSetting } from "@/server/modules/settings/settings.service";
import { requireStaff } from "@/server/web/staff-context";

const STEP: Record<string, string> = {
  assigned: "New delivery",
  accepted: "Go to the store",
  picked_up: "Bags collected",
  out_for_delivery: "On the way",
};

function mapsUrl(a: {
  lat: number | null;
  lng: number | null;
  house: string;
  road: string;
  zoneCode: string;
}) {
  const q =
    a.lat != null && a.lng != null
      ? `${a.lat},${a.lng}`
      : `${a.house}, ${a.road}, ${a.zoneCode.replace(/_/g, " ")}, Dhaka`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

async function Work() {
  const { db, principal } = await requireStaff("rider");
  const [[me], { items }, { trackingIntervalSeconds }] = await Promise.all([
    db
      .select({ status: deliveryPersonnel.status })
      .from(deliveryPersonnel)
      .where(eq(deliveryPersonnel.userId, principal.userId)),
    listRiderAssignments(db, principal, "active"),
    getSetting(db, "delivery_modes"),
  ]);
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <ShiftToggle status={me?.status ?? "offline"} />
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-stone-400 bg-white p-8 text-center text-body text-ink-600">
          No deliveries assigned. New ones appear here.
        </p>
      ) : (
        items.map((a) => (
          <article key={a.id} className="space-y-4 rounded-lg border border-stone-200 bg-white p-4">
            <header className="flex items-center justify-between gap-2">
              <h2 className="text-h3 font-semibold tabular-nums">{a.orderNo}</h2>
              <span className="rounded-full bg-green-50 px-2.5 py-1 text-caption font-medium text-green-800">
                {STEP[a.status] ?? a.status}
              </span>
            </header>
            {a.slotStartsAt && a.slotEndsAt ? (
              <p className="text-body-sm text-ink-600">
                Deliver {formatDay(a.slotStartsAt)}, {formatWindow(a.slotStartsAt, a.slotEndsAt)}
                {a.attemptNo > 1 ? ` · attempt ${a.attemptNo}` : ""}
              </p>
            ) : null}
            {a.pickups.length > 0 && ["assigned", "accepted"].includes(a.status) ? (
              <ul className="space-y-2">
                {a.pickups.map((p, i) => (
                  <li key={i} className="flex gap-3 rounded-md bg-stone-100 p-3 text-body-sm">
                    <Store className="mt-0.5 size-5 shrink-0 text-green-700" aria-hidden />
                    <span>
                      <span className="block font-medium">{p.storeName}</span>
                      <span className="block text-ink-600">{p.storeAddress}</span>
                      <span className="block text-ink-600">
                        {p.status === "ready" ? `Ready · ${p.bagCount ?? "?"} bags` : "Still picking"}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {a.customer ? (
              <div className="space-y-2 text-body-sm">
                <p className="flex gap-3">
                  <MapPin className="mt-0.5 size-5 shrink-0 text-green-700" aria-hidden />
                  <span>
                    <span className="block font-medium">{a.customer.name}</span>
                    {[
                      a.customer.address.house,
                      a.customer.address.road,
                      a.customer.address.flat && `Flat ${a.customer.address.flat}`,
                      a.customer.address.floor && `Floor ${a.customer.address.floor}`,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    {a.customer.address.landmark ? (
                      <span className="block text-ink-600">Near {a.customer.address.landmark}</span>
                    ) : null}
                    {a.customer.address.note ? (
                      <span className="block text-ink-600">Note: {a.customer.address.note}</span>
                    ) : null}
                    <a
                      href={mapsUrl(a.customer.address)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 flex min-h-11 w-fit items-center font-medium text-green-800 underline"
                    >
                      Open in Maps
                    </a>
                  </span>
                </p>
                <p className="flex items-center gap-3">
                  <Phone className="size-5 shrink-0 text-green-700" aria-hidden />
                  {a.customer.phone.includes("X") || a.customer.phone.includes("*") ? (
                    <span className="tabular-nums">{a.customer.phone} · full number after pickup</span>
                  ) : (
                    <a
                      href={`tel:${a.customer.phone}`}
                      className="min-h-11 content-center font-medium text-green-800 tabular-nums underline"
                    >
                      {a.customer.phone}
                    </a>
                  )}
                </p>
              </div>
            ) : null}
            {a.collectPaisa > 0 ? (
              <p className="rounded-md bg-saffron-100 px-3 py-2 text-body font-medium">
                Collect cash: <span className="tabular-nums">{formatPaisa(a.collectPaisa)}</span>
              </p>
            ) : (
              <p className="text-body-sm text-ink-600">Already paid. Collect nothing.</p>
            )}
            {["picked_up", "out_for_delivery"].includes(a.status) ? (
              <LocationSharing assignmentId={a.id} intervalSeconds={trackingIntervalSeconds} />
            ) : null}
            <AssignmentAction id={a.id} status={a.status} collectPaisa={a.collectPaisa} />
          </article>
        ))
      )}
    </div>
  );
}

export default function RiderHome() {
  return (
    <>
      <div className="mx-auto mb-4 flex max-w-lg items-center justify-between gap-4">
        <h1 className="text-h2 font-semibold">Deliveries</h1>
        <RefreshButton />
      </div>
      <Suspense fallback={<PageSkeleton />}>
        <Work />
      </Suspense>
    </>
  );
}
