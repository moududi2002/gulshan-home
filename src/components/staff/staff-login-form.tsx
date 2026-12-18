"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ApiError, api } from "@/components/shop/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Surface = "admin" | "ops" | "store" | "rider" | "support";
type Step =
  | { kind: "phone" }
  | { kind: "code"; challengeId: string }
  | { kind: "enroll"; secret: string; otpauthUri: string }
  | { kind: "totp" };

/**
 * Staff sign-in: phone + SMS code, then an authenticator code where the surface needs
 * two-factor. First-time two-factor shows the setup key once.
 */
export function StaffLoginForm({
  surface,
  initialMfa,
}: {
  surface: Surface;
  initialMfa?: "enroll" | "required";
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(initialMfa === "required" ? { kind: "totp" } : { kind: "phone" });
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [enrollStarted, setEnrollStarted] = useState(false);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  const done = () => {
    router.replace(`/${surface}`);
    router.refresh();
  };

  async function startEnroll() {
    const r = await api<{ secret: string; otpauthUri: string }>("POST", "/api/v1/staff/auth/totp/enroll", {
      surface,
    });
    setStep({ kind: "enroll", ...r });
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (step.kind === "phone")
      return run(async () => {
        const r = await api<{ challengeId: string }>("POST", "/api/v1/staff/auth/otp/request", { phone });
        setCode("");
        setStep({ kind: "code", challengeId: r.challengeId });
      });
    if (step.kind === "code")
      return run(async () => {
        const r = await api<{ mfa: "not_required" | "required" | "enroll" }>(
          "POST",
          "/api/v1/staff/auth/otp/verify",
          {
            phone,
            challengeId: step.challengeId,
            code,
            surface,
          },
        );
        setCode("");
        if (r.mfa === "not_required") return done();
        if (r.mfa === "required") return setStep({ kind: "totp" });
        await startEnroll();
      });
    return run(async () => {
      await api("POST", "/api/v1/staff/auth/totp/verify", { surface, code });
      done();
    });
  };

  if (initialMfa === "enroll" && step.kind === "phone" && !enrollStarted) {
    return (
      <div className="space-y-4">
        <p className="text-body-sm text-ink-600">
          This area needs an authenticator app. Set it up to continue.
        </p>
        <Button
          className="w-full"
          loading={busy}
          onClick={() => {
            setEnrollStarted(true);
            void run(startEnroll);
          }}
        >
          Set up authenticator
        </Button>
        <p aria-live="polite" className="text-body-sm text-danger-600 empty:hidden">
          {error}
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      {step.kind === "phone" ? (
        <Input
          label="Mobile number"
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder="01XXXXXXXXX"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={error ?? undefined}
        />
      ) : null}
      {step.kind === "enroll" ? (
        <div className="space-y-2 rounded-md border border-stone-200 bg-stone-100 p-4 text-body-sm">
          <p className="font-medium">Add this key to your authenticator app (Google Authenticator, Authy…)</p>
          <p className="font-mono break-all select-all">{step.secret}</p>
          <p className="text-ink-600">It is shown only once. Then enter the 6-digit code the app shows.</p>
        </div>
      ) : null}
      {step.kind !== "phone" ? (
        <Input
          label={step.kind === "code" ? "6-digit SMS code" : "6-digit authenticator code"}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          error={error ?? undefined}
          autoFocus
        />
      ) : null}
      <Button
        type="submit"
        size="lg"
        className="w-full"
        loading={busy}
        disabled={step.kind === "phone" ? phone.trim().length < 10 : code.length !== 6}
      >
        {step.kind === "phone" ? "Send code" : step.kind === "code" ? "Continue" : "Verify and sign in"}
      </Button>
    </form>
  );
}
