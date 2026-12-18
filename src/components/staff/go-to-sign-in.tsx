"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Sends a signed-out visitor to the panel's sign-in. Done on the client so the panel
 * layout itself never throws a redirect while Next.js checks instant navigation.
 */
export function GoToSignIn({ href }: { href: string }) {
  const router = useRouter();
  useEffect(() => router.replace(href), [router, href]);
  return (
    <main className="flex min-h-dvh items-center justify-center p-6 text-body text-ink-600">
      <p>
        Please{" "}
        <Link href={href} className="font-medium text-green-800 underline">
          sign in
        </Link>{" "}
        to continue.
      </p>
    </main>
  );
}
