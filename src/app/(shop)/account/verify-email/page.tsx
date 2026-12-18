import { CheckCircle2, AlertCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Container } from "@/components/shop/container";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { isAppError } from "@/server/http/errors";
import { confirmEmail } from "@/server/notify/email-verification";
import { param } from "@/server/web/page-params";
import { getShopContext } from "@/server/web/shop-context";

export const metadata: Metadata = { title: "Confirm email", robots: { index: false } };

async function Verify({ searchParams }: PageProps<"/account/verify-email">) {
  const token = param((await searchParams).token) ?? "";
  const { db, userId } = await getShopContext();
  if (!userId) redirect(`/login?next=${encodeURIComponent(`/account/verify-email?token=${token}`)}`);
  let result: { ok: true; email: string } | { ok: false; message: string };
  try {
    result = { ok: true, ...(await confirmEmail(db, userId, token)) };
  } catch (err) {
    if (!isAppError(err)) throw err;
    result = { ok: false, message: err.message };
  }
  return (
    <Container className="py-12">
      <div className="mx-auto max-w-md rounded-lg border border-stone-200 bg-white p-6">
        {result.ok ? (
          <p role="status" className="flex gap-3 text-body">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-green-700" aria-hidden />
            <span>
              <span className="block font-medium">Email confirmed</span>
              <span className="block text-body-sm text-ink-600">Receipts will go to {result.email}.</span>
            </span>
          </p>
        ) : (
          <p role="alert" className="flex gap-3 text-body">
            <AlertCircle className="mt-0.5 size-5 shrink-0 text-danger-600" aria-hidden />
            <span>{result.message}</span>
          </p>
        )}
        <Link
          href="/account"
          className="mt-4 inline-flex min-h-11 items-center font-medium text-green-800 underline"
        >
          Back to your account
        </Link>
      </div>
    </Container>
  );
}

export default function VerifyEmailPage(props: PageProps<"/account/verify-email">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Verify {...props} />
    </Suspense>
  );
}
