"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { type ApiError, api } from "@/components/shop/api";
import { Button } from "@/components/ui/button";

/** Publish / hide one review. */
export function ReviewActions({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function set(next: "published" | "hidden") {
    setBusy(next);
    setError(null);
    try {
      await api("PATCH", `/api/v1/admin/reviews/${id}`, { status: next });
      router.refresh();
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {status !== "published" ? (
        <Button size="sm" loading={busy === "published"} onClick={() => set("published")}>
          Publish
        </Button>
      ) : null}
      {status !== "hidden" ? (
        <Button size="sm" variant="secondary" loading={busy === "hidden"} onClick={() => set("hidden")}>
          Hide
        </Button>
      ) : null}
      <span aria-live="polite" className="text-body-sm text-danger-600 empty:hidden">
        {error}
      </span>
    </div>
  );
}
