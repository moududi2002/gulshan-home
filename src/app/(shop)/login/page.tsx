import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Container } from "@/components/shop/container";
import { LoginForm } from "@/components/shop/login-form";
import { PageSkeleton } from "@/components/shop/page-skeleton";
import { safeNext } from "@/lib/safe-next";
import { getShopContext } from "@/server/web/shop-context";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

async function LoginContent({ searchParams }: PageProps<"/login">) {
  const next = safeNext((await searchParams).next);
  const { userId } = await getShopContext();
  if (userId) redirect(next);
  return (
    <Container className="py-10 md:py-16">
      <div className="mx-auto max-w-md rounded-lg border border-stone-200 bg-white p-6 md:p-8">
        <h1 className="font-display text-h2 font-semibold">Sign in or create an account</h1>
        <p className="mt-2 text-body text-ink-600">
          Use your mobile number. Your cart stays with you after you sign in.
        </p>
        <div className="mt-6">
          <LoginForm next={next} />
        </div>
      </div>
    </Container>
  );
}

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LoginContent {...props} />
    </Suspense>
  );
}
