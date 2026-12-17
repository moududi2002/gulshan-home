/**
 * Money is always stored and calculated as integer paisa (1 BDT = 100 paisa).
 * Never use floats for money. These helpers only format for display.
 */

export type Paisa = number;

/**
 * Formats paisa as BDT for display: ৳85, ৳1,250, ৳12.50.
 * Decimals are shown only when non-zero (design-system rule).
 */
export function formatPaisa(amount: Paisa): string {
  if (!Number.isSafeInteger(amount)) {
    throw new TypeError(`formatPaisa expects an integer paisa amount, got ${amount}`);
  }
  const negative = amount < 0;
  const abs = Math.abs(amount);
  const taka = Math.trunc(abs / 100);
  const paisa = abs % 100;

  const takaText = taka.toLocaleString("en-US");
  const text = paisa === 0 ? takaText : `${takaText}.${String(paisa).padStart(2, "0")}`;
  return `${negative ? "−" : ""}৳${text}`;
}

/** Whole-number percentage saved between a compare-at price and the selling price, rounded down. */
export function discountPercent(compareAt: Paisa, price: Paisa): number {
  if (!Number.isSafeInteger(compareAt) || !Number.isSafeInteger(price)) {
    throw new TypeError("discountPercent expects integer paisa amounts");
  }
  if (compareAt <= 0 || price >= compareAt) return 0;
  return Math.floor(((compareAt - price) * 100) / compareAt);
}
