import Link from "next/link";
import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";

/** Message plus one next step. Used when a list has nothing to show. */
export function EmptyState({
  title,
  body,
  action,
  icon,
}: {
  title: string;
  body?: string;
  action?: { href: string; label: string };
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-lg border border-dashed border-stone-400 bg-white px-6 py-12 text-center">
      {icon ? <div className="mb-3 text-green-700">{icon}</div> : null}
      <h2 className="text-h3 font-semibold text-ink-900">{title}</h2>
      {body ? <p className="mt-1 max-w-md text-body text-ink-600">{body}</p> : null}
      {action ? (
        <Link href={action.href} className={buttonVariants({ className: "mt-5" })}>
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}
