import { redirect } from "next/navigation";
import { getStaffState } from "@/server/web/staff-context";
import { StaffLoginForm } from "./staff-login-form";

export const SURFACE_TITLE = {
  admin: "Admin",
  ops: "Operations",
  store: "Store portal",
  rider: "Rider",
  support: "Support desk",
} as const;

/** Sign-in screen for one staff surface. Already signed in → straight to the panel. */
export async function StaffLoginPage({ surface }: { surface: keyof typeof SURFACE_TITLE }) {
  const state = await getStaffState(surface);
  if (state.kind === "ok") redirect(`/${surface}`);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-cream px-4 py-10">
      <div className="w-full max-w-sm rounded-lg border border-stone-200 bg-white p-6">
        <p className="font-display text-h3 font-semibold text-green-800">
          Gulshan <span className="text-saffron-700">Home</span>
        </p>
        <h1 className="mt-4 text-h2 font-semibold">{SURFACE_TITLE[surface]} sign in</h1>
        <p className="mt-1 text-body-sm text-ink-600">
          For Gulshan Home staff only. Every sign-in is logged.
        </p>
        {state.kind === "no_access" ? (
          <p role="alert" className="mt-4 text-body-sm text-danger-600">
            Your account does not have access to this area. Sign in with another number or ask an admin.
          </p>
        ) : null}
        <div className="mt-6">
          <StaffLoginForm
            surface={surface}
            initialMfa={state.kind === "mfa" ? (state.enrolled ? "required" : "enroll") : undefined}
          />
        </div>
      </div>
    </main>
  );
}
