import { describe, expect, it } from "vitest";
import { allocateLines, type AllocationOffer } from "./allocation";

const offer = (
  storeId: string,
  variantId: string,
  freeQty: number,
  costPricePaisa = 100,
): AllocationOffer => ({
  offerId: `${storeId}-${variantId}`,
  storeId,
  variantId,
  freeQty,
  costPricePaisa,
});

describe("store allocation", () => {
  const lines = [
    { variantId: "rice", quantity: 2 },
    { variantId: "oil", quantity: 1 },
  ];

  it("prefers a single store that has everything, then the cheaper one", () => {
    const res = allocateLines(
      lines,
      [
        offer("A", "rice", 5, 120),
        offer("A", "oil", 5, 200),
        offer("B", "rice", 5, 100),
        offer("B", "oil", 5, 210),
        offer("C", "rice", 9, 50),
      ],
      3,
    );
    expect(res.missing).toEqual([]);
    expect([...res.assignments.values()].map((o) => o.storeId)).toEqual(["B", "B"]); // 410 < 440
  });

  it("splits across stores when no single store can supply every line", () => {
    const res = allocateLines(lines, [offer("A", "rice", 5), offer("B", "oil", 1)], 3);
    expect(res.assignments.get("rice")!.storeId).toBe("A");
    expect(res.assignments.get("oil")!.storeId).toBe("B");
    expect(res.missing).toEqual([]);
  });

  it("never splits a line and ignores stores without enough free stock", () => {
    const res = allocateLines(lines, [offer("A", "rice", 1), offer("B", "rice", 1), offer("A", "oil", 3)], 3);
    expect(res.missing).toEqual(["rice"]);
    expect(res.assignments.get("oil")!.storeId).toBe("A");
  });

  it("respects the store limit", () => {
    const three = [...lines, { variantId: "salt", quantity: 1 }];
    const res = allocateLines(three, [offer("A", "rice", 5), offer("B", "oil", 5), offer("C", "salt", 5)], 2);
    expect(res.assignments.size).toBe(2);
    expect(res.missing).toHaveLength(1);
  });
});
