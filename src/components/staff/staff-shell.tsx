import type { ReactNode } from "react";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { getStaffState } from "@/server/web/staff-context";
import { GoToSignIn } from "./go-to-sign-in";
import { SURFACE_TITLE } from "./staff-login-page";
import { StaffNav, StaffSignOut } from "./staff-nav";

export const STAFF_NAV = {
  ops: [
    { href: "/ops", label: "Orders" },
    { href: "/ops/refunds", label: "Refunds" },
    { href: "/ops/cod", label: "Cash collected" },
    { href: "/ops/support", label: "Support" },
  ],
  support: [{ href: "/support", label: "Requests" }],
  store: [{ href: "/store", label: "Pick list" }],
  rider: [
    { href: "/rider", label: "Deliveries" },
    { href: "/rider/earnings", label: "Earnings" },
  ],
  admin: [
    { href: "/admin", label: "Overview" },
    { href: "/admin/coupons", label: "Coupons" },
    { href: "/admin/reviews", label: "Reviews" },
    { href: "/admin/pricing", label: "Fees and limits" },
    { href: "/admin/business", label: "Business details" },
  ],
} as const;

type Surface = keyof typeof STAFF_NAV;

/** Signed-in frame for a staff panel. Anyone not fully signed in goes to the surface's login. */
export async function StaffShell({ surface, children }: { surface: Surface; children: ReactNode }) {
  const state = await getStaffState(surface);
  if (state.kind !== "ok") return <GoToSignIn href={`/${surface}/login`} />;
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2 md:px-6">
          <p className="font-display text-body font-semibold text-green-800">
            Gulshan <span className="text-saffron-700">Home</span>
            <span className="ml-2 rounded-full bg-stone-100 px-2 py-0.5 font-sans text-caption font-medium text-ink-600">
              {SURFACE_TITLE[surface]}
            </span>
          </p>
          <div className="order-3 w-full md:order-none md:w-auto md:flex-1">
            <StaffNav items={[...STAFF_NAV[surface]]} />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-body-sm text-ink-600 sm:inline">
              {state.name ?? state.phoneMasked}
            </span>
            <StaffSignOut surface={surface} />
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 md:px-6">
        {children}
      </main>
    </div>
  );
}

export { PageSkeleton as StaffSkeleton };
