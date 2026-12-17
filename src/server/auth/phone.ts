const BANGLA_DIGITS = "০১২৩৪৫৬৭৮৯";

/**
 * Bangladeshi mobile numbers only (+880 1[3-9]XXXXXXXX). Accepts common local input forms
 * ("01712-345678", "8801712345678", "+880 1712 345678") and returns E.164, or null.
 */
export function normalizeBdPhone(input: string): string | null {
  const digits = input
    .normalize("NFKC")
    .replace(/[০-৯]/g, (d) => String(BANGLA_DIGITS.indexOf(d)))
    .replace(/[\s\-().]/g, "");
  let national: string | null = null;
  if (/^\+8801\d{9}$/.test(digits)) national = digits.slice(4);
  else if (/^8801\d{9}$/.test(digits)) national = digits.slice(3);
  else if (/^01\d{9}$/.test(digits)) national = digits.slice(1);
  else if (/^1\d{9}$/.test(digits)) national = digits;
  if (!national || !/^1[3-9]\d{8}$/.test(national)) return null;
  return `+880${national}`;
}

/** Masks a phone for staff views: +8801712345678 → 01XXX-XXX678. */
export function maskPhone(e164: string): string {
  const national = e164.startsWith("+880") ? `0${e164.slice(4)}` : e164;
  return `${national.slice(0, 2)}XXX-XXX${national.slice(-3)}`;
}
