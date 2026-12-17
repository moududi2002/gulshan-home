import { describe, expect, it } from "vitest";
import {
  categoryUpdateInput,
  productListQuery,
  variantCreateInput,
  variantUpdateInput,
} from "./catalog.schema";
import { likePattern } from "./catalog.query";

describe("catalog input rules", () => {
  it("escapes LIKE wildcards in search text", () => {
    expect(likePattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });

  it("never fills defaults into a PATCH", () => {
    expect(categoryUpdateInput.parse({ nameEn: "Fresh" })).toEqual({ nameEn: "Fresh" });
    expect(variantUpdateInput.parse({ label: "1 kg" })).toEqual({ label: "1 kg" });
    expect(() => categoryUpdateInput.parse({})).toThrow();
  });

  it("defaults sold-by on create and checks compare-at price", () => {
    const v = variantCreateInput.parse({
      sku: "RICE-5KG",
      label: "5 kg",
      netQty: 5,
      unit: "kg",
      pricePaisa: 50_000,
    });
    expect(v.soldBy).toBe("unit");
    expect(() =>
      variantCreateInput.parse({
        sku: "A1",
        label: "x",
        netQty: 1,
        unit: "pc",
        pricePaisa: 100,
        compareAtPaisa: 100,
      }),
    ).toThrow();
  });

  it("normalises search text and bounds paging", () => {
    expect(productListQuery.parse({ q: "  red   lentil " }).q).toBe("red lentil");
    expect(() => productListQuery.parse({ q: "a" })).toThrow();
    expect(() => productListQuery.parse({ limit: "500" })).toThrow();
    expect(() => productListQuery.parse({ unknown: "1" })).toThrow();
  });

  it("only accepts https image URLs", async () => {
    const { imageCreateInput } = await import("./catalog.schema");
    expect(
      imageCreateInput.safeParse({ url: "https://images.unsplash.com/photo-1", altEn: "Rice" }).success,
    ).toBe(true);
    expect(imageCreateInput.safeParse({ url: "http://example.com/a.jpg", altEn: "x" }).success).toBe(false);
    expect(imageCreateInput.safeParse({ url: "javascript:alert(1)", altEn: "x" }).success).toBe(false);
  });
});
