/**
 * Chooses which partner store supplies each order line (pure, deterministic).
 *
 * Rules (ecommerce skill, "Local store sourcing"; PRD Q7):
 * 1. Prefer one store for the whole order (fewer pickups); among those, the lowest total cost.
 * 2. Otherwise cover the lines greedily: each round take the store that can supply the most
 *    remaining lines (ties: lower cost, then store id), up to `maxStores` stores.
 * 3. A line is never split across stores, and a store only counts for a line when its free
 *    stock covers the whole quantity.
 */

export type AllocationLine = { variantId: string; quantity: number };
export type AllocationOffer = {
  offerId: string;
  storeId: string;
  variantId: string;
  freeQty: number;
  costPricePaisa: number;
};
export type Allocation = {
  /** variantId → chosen offer */
  assignments: Map<string, AllocationOffer>;
  /** Lines no allowed store can supply in full. */
  missing: string[];
};

export function allocateLines(
  lines: AllocationLine[],
  offers: AllocationOffer[],
  maxStores: number,
): Allocation {
  // Best (cheapest) usable offer per store per variant.
  const byStore = new Map<string, Map<string, AllocationOffer>>();
  for (const line of lines) {
    for (const o of offers) {
      if (o.variantId !== line.variantId || o.freeQty < line.quantity) continue;
      const m = byStore.get(o.storeId) ?? new Map<string, AllocationOffer>();
      const current = m.get(o.variantId);
      if (!current || o.costPricePaisa < current.costPricePaisa) m.set(o.variantId, o);
      byStore.set(o.storeId, m);
    }
  }
  const costFor = (store: Map<string, AllocationOffer>, variantIds: string[]) =>
    variantIds.reduce(
      (s, v) =>
        s + (store.get(v)?.costPricePaisa ?? 0) * (lines.find((l) => l.variantId === v)?.quantity ?? 0),
      0,
    );

  const all = lines.map((l) => l.variantId);
  const stores = [...byStore.entries()].sort(([a], [b]) => (a < b ? -1 : 1));

  // 1. One store for everything.
  const whole = stores
    .filter(([, m]) => all.every((v) => m.has(v)))
    .sort(([a, ma], [b, mb]) => costFor(ma, all) - costFor(mb, all) || (a < b ? -1 : 1));
  if (whole.length > 0) {
    const [, m] = whole[0];
    return { assignments: new Map(all.map((v) => [v, m.get(v)!])), missing: [] };
  }

  // 2. Greedy cover.
  const assignments = new Map<string, AllocationOffer>();
  let remaining = [...all];
  const used = new Set<string>();
  while (remaining.length > 0 && used.size < maxStores) {
    let best: { id: string; covers: string[]; cost: number } | null = null;
    for (const [id, m] of stores) {
      if (used.has(id)) continue;
      const covers = remaining.filter((v) => m.has(v));
      if (covers.length === 0) continue;
      const cost = costFor(m, covers);
      if (
        !best ||
        covers.length > best.covers.length ||
        (covers.length === best.covers.length && cost < best.cost)
      ) {
        best = { id, covers, cost };
      }
    }
    if (!best) break;
    used.add(best.id);
    const m = byStore.get(best.id)!;
    for (const v of best.covers) assignments.set(v, m.get(v)!);
    remaining = remaining.filter((v) => !best.covers.includes(v));
  }
  return { assignments, missing: remaining };
}
