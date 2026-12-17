/** First value of a search param, trimmed. */
export function param(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return s?.trim() || undefined;
}

/** Page number from the query string, 1 to 100. */
export function pageParam(v: string | string[] | undefined): number {
  const n = Number(param(v) ?? 1);
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : 1;
}
