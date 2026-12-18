import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/** Read-only star rating with the number as text (never stars alone). */
export function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-saffron-700", className)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden="true"
          className={cn("size-4", n <= Math.round(value) ? "fill-current" : "text-stone-400")}
        />
      ))}
      <span className="sr-only">{value} out of 5</span>
    </span>
  );
}
