import { cn } from "@/lib/utils";

/**
 * One label/amount pair inside a `<dl>` price summary. `strong` is the total line and draws
 * its own top rule, so the `<dl>` only ever holds these rows (valid description list).
 */
export function SummaryRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex justify-between gap-4",
        strong ? "mt-1 border-t border-stone-200 pt-3 text-body font-semibold" : "text-body-sm text-ink-600",
      )}
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
