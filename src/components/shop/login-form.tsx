"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "./api";

type Challenge = { challengeId: string; phone: string; resendAfterSeconds: number; expiresInSeconds: number };

/**
 * Phone sign-in in two steps: request a 6-digit code, then enter it. New phone numbers get an
 * account on first sign-in, so there is no separate registration form.
 */
export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await api<Omit<Challenge, "phone">>("POST", "/api/v1/auth/otp/request", { phone });
      setChallenge({ ...r, phone });
      setCode("");
      setWait(r.resendAfterSeconds);
      requestAnimationFrame(() => codeRef.current?.focus());
    } catch (err) {
      const e2 = err as ApiError;
      if (e2.retryAfterSeconds) setWait(e2.retryAfterSeconds);
      setError(e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!challenge) return;
    setError(null);
    setBusy(true);
    try {
      await api("POST", "/api/v1/auth/otp/verify", {
        phone: challenge.phone,
        challengeId: challenge.challengeId,
        code,
      });
      router.replace(next);
      router.refresh();
    } catch (err) {
      setError((err as ApiError).message);
      setBusy(false);
    }
  }

  if (!challenge) {
    return (
      <form onSubmit={sendCode} className="space-y-5" noValidate>
        <Input
          label="Mobile number"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder="01XXXXXXXXX"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={error ?? undefined}
          hint="We'll text you a 6-digit code. New here? Your account is created when you sign in."
          required
        />
        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={busy}
          disabled={phone.trim().length < 10 || wait > 0}
        >
          {wait > 0 ? `Try again in ${wait}s` : "Send code"}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={verify} className="space-y-5" noValidate>
      <p className="text-body-sm text-ink-600">
        We sent a code to <span className="font-medium text-ink-900 tabular-nums">{challenge.phone}</span>.{" "}
        <button
          type="button"
          className="font-medium text-green-700 underline-offset-4 hover:underline"
          onClick={() => {
            setChallenge(null);
            setError(null);
          }}
        >
          Change number
        </button>
      </p>
      <Input
        ref={codeRef}
        label="6-digit code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        maxLength={6}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
        error={error ?? undefined}
        required
      />
      <Button type="submit" size="lg" className="w-full" loading={busy} disabled={code.length !== 6}>
        Sign in
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="w-full"
        disabled={wait > 0 || busy}
        onClick={() => sendCode()}
      >
        {wait > 0 ? `Resend code in ${wait}s` : "Resend code"}
      </Button>
    </form>
  );
}
