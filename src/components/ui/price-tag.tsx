import { cn } from "@/lib/utils";
import { discountPercent, formatPaisa, type Paisa } from "@/lib/money";

export type PriceTagProps = {
  price: Paisa;
  /** Original price, shown struck through when higher than `price`. */
  compareAt?: Paisa;
  /** Unit label, e.g. "kg" renders as "৳120/kg". */
  perUnit?: string;
  /** Hide the "N% off" text, e.g. when a card already shows a discount badge. */
  hideDiscount?: boolean;
  className?: string;
};

export function PriceTag({ price, compareAt, perUnit, hideDiscount = false, className }: PriceTagProps) {
  const off = compareAt ? discountPercent(compareAt, price) : 0;

  return (
    <div className={cn("flex flex-wrap items-baseline gap-x-2", className)}>
      <span className="text-price font-semibold text-ink-900 tabular-nums">
        {formatPaisa(price)}
        {perUnit ? <span className="text-body-sm font-normal text-ink-600">/{perUnit}</span> : null}
      </span>
      {off > 0 && compareAt ? (
        <>
          <s className="text-body-sm text-ink-600 tabular-nums">
            <span className="sr-only">Was </span>
            {formatPaisa(compareAt)}
          </s>
          {hideDiscount ? null : (
            <span className="text-caption font-medium text-saffron-700">{off}% off</span>
          )}
        </>
      ) : null}
    </div>
  );
}
