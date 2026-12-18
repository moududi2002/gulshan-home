"use client";

import { Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { type ApiError, api } from "./api";

type Existing = { rating: number; title: string | null; body: string | null; status: string } | null;

const STATUS_TEXT: Record<string, string> = {
  pending: "Your review is waiting to be checked by our team before it is shown.",
  published: "Your review is published.",
  hidden: "Your review is not shown. You can edit it and send it again.",
};

/** Star picker (radio group) + optional title and text. Editing sends it back to moderation. */
export function ReviewForm({ productId, existing }: { productId: string; existing: Existing }) {
  const router = useRouter();
  const [open, setOpen] = useState(!existing);
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [title, setTitle] = useState(existing?.title ?? "");
  const [body, setBody] = useState(existing?.body ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!rating) {
      setError("Choose from 1 to 5 stars.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api("PUT", `/api/v1/me/reviews/${productId}`, { rating, title: title.trim(), body: body.trim() });
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <div className="rounded-lg border border-stone-200 bg-white p-4 text-body-sm">
        <p>{STATUS_TEXT[existing?.status ?? "pending"]}</p>
        <Button variant="secondary" size="sm" className="mt-3" onClick={() => setOpen(true)}>
          Edit your review
        </Button>
      </div>
    );

  return (
    <form onSubmit={submit} noValidate className="space-y-4 rounded-lg border border-stone-200 bg-white p-4">
      <fieldset>
        <legend className="text-body-sm font-medium">Your rating</legend>
        <div className="mt-1 flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="cursor-pointer">
              <input
                type="radio"
                name="rating"
                value={n}
                checked={rating === n}
                onChange={() => setRating(n)}
                className="peer sr-only"
              />
              <span className="flex size-11 items-center justify-center rounded-md peer-focus-visible:outline-2 peer-focus-visible:outline-green-600">
                <Star
                  aria-hidden="true"
                  className={cn(
                    "size-7",
                    n <= rating ? "fill-saffron-500 text-saffron-700" : "text-stone-400",
                  )}
                />
              </span>
              <span className="sr-only">
                {n} {n === 1 ? "star" : "stars"}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <Input
        label="Title (optional)"
        maxLength={80}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <Textarea
        label="Your review (optional)"
        rows={4}
        maxLength={2000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        hint="Our team reads every review before it is shown."
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={busy}>
          {existing ? "Send changes" : "Send review"}
        </Button>
        {existing ? (
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        ) : null}
        <p aria-live="polite" className="text-body-sm text-danger-600 empty:hidden">
          {error}
        </p>
      </div>
    </form>
  );
}
