import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

/** For addresses that match no route at all (outside the shop layout). */
export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-content flex-1 flex-col items-center justify-center px-4 py-16 text-center">
      <p className="font-display text-h2 font-semibold text-green-800">
        Gulshan <span className="font-medium text-saffron-700 italic">Home</span>
      </p>
      <h1 className="mt-6 text-h2 font-semibold text-ink-900">We could not find that page</h1>
      <p className="mt-2 max-w-md text-body text-ink-600">The link may be old or mistyped.</p>
      <Link href="/" className={buttonVariants({ className: "mt-6" })}>
        Go to the home page
      </Link>
    </main>
  );
}
