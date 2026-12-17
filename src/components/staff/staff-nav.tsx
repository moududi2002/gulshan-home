"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/components/shop/api";
import { cn } from "@/lib/utils";

export function StaffNav({ items }: { items: { href: string; label: string }[] }) {
  const path = usePathname();
  const active = (href: string) =>
    items
      .filter((i) => path === i.href || path.startsWith(`${i.href}/`))
      .sort((a, b) => b.href.length - a.href.length)[0]?.href === href;
  return (
    <nav aria-label="Sections" className="-mx-1 flex gap-1 overflow-x-auto">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={active(i.href) ? "page" : undefined}
          className={cn(
            "flex min-h-11 shrink-0 items-center rounded-md px-3 text-body-sm font-medium transition-colors duration-120",
            active(i.href) ? "bg-green-700 text-white" : "text-ink-900 hover:bg-stone-100",
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

export function StaffSignOut({ surface }: { surface: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className="min-h-11 rounded-md px-3 text-body-sm text-ink-600 hover:bg-stone-100 hover:text-ink-900"
      onClick={async () => {
        setBusy(true);
        await api("POST", "/api/v1/auth/logout").catch(() => null);
        router.replace(`/${surface}/login`);
        router.refresh();
      }}
    >
      Sign out
    </button>
  );
}
