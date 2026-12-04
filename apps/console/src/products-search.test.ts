import { describe, expect, it } from "vitest";
import { readProductsSearch, sortBy } from "./products-search.js";

describe("the Products view's search params", () => {
  it("reads the open Product and every filter", () => {
    expect(
      readProductsSearch({
        product: "p-1",
        q: "rib",
        category: "c-1",
        unavailable: 1,
        nophoto: "1",
      }),
    ).toEqual({ product: "p-1", q: "rib", category: "c-1", unavailable: 1, nophoto: 1 });
  });

  it("reads a search that the URL parsed as a number as text", () => {
    expect(readProductsSearch({ q: 250 })).toEqual({ q: "250" });
  });

  it("reads the sort, descending behind a minus", () => {
    expect(readProductsSearch({ sort: "price" })).toEqual({ sort: "price" });
    expect(readProductsSearch({ sort: "-tolerance" })).toEqual({ sort: "-tolerance" });
  });

  it("drops a sort on a column that cannot be sorted", () => {
    expect(readProductsSearch({ sort: "categoryIds" })).toEqual({});
    expect(readProductsSearch({ sort: "--name" })).toEqual({});
  });

  it("drops what it does not understand, and empty values", () => {
    expect(
      readProductsSearch({
        q: "",
        category: ["c-1"],
        unavailable: "yes",
        nophoto: true,
        page: 2,
      }),
    ).toEqual({});
  });

  it("sorts a grid column by its id, descending behind a minus", () => {
    expect(sortBy("price", false)).toBe("price");
    expect(sortBy("tolerance", true)).toBe("-tolerance");
  });

  it("gives no sort for a grid column that cannot be sorted", () => {
    expect(sortBy("categoryIds", true)).toBeUndefined();
  });
});
