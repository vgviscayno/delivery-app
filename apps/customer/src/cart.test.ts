import type { Product } from "@courier/domain";
import { describe, expect, it } from "vitest";
import {
  amountInCart,
  cartTotal,
  changeAmount,
  checkLine,
  EMPTY_CART,
  putLine,
  rateOf,
  refreshCart,
  refusalFlags,
  removeLine,
  startingAmount,
} from "./cart";

const tocino: Product = {
  id: "tocino",
  name: "Tocino",
  description: null,
  photoPath: null,
  available: true,
  price: { type: "per_unit", unitPriceCentavos: 18550 },
};

const ribeye: Product = {
  id: "ribeye",
  name: "Ribeye",
  description: null,
  photoPath: null,
  available: true,
  price: {
    type: "per_weight",
    pricePerKgCentavos: 115000,
    weightStepGrams: 125,
    toleranceGrams: 250,
  },
};

describe("cart", () => {
  it("totals a per-unit line as its price times its quantity, with no estimate", () => {
    const cart = putLine(EMPTY_CART, tocino, 3);

    expect(cartTotal(cart)).toEqual({ centavos: 55650, estimated: false });
  });

  it("counts a per-weight line at its estimated weight, which makes the total an estimate", () => {
    const cart = putLine(putLine(EMPTY_CART, tocino, 3), ribeye, 375);

    expect(cartTotal(cart)).toEqual({ centavos: 98775, estimated: true });
  });

  it("keeps one line per Product: putting it again sets its amount where it stands", () => {
    const cart = putLine(
      putLine(putLine(EMPTY_CART, ribeye, 375), tocino, 1),
      ribeye,
      1000,
    );

    expect(cart.map((line) => [line.productId, line.amount])).toEqual([
      ["ribeye", 1000],
      ["tocino", 1],
    ]);
    expect(amountInCart(cart, "ribeye")).toBe(1000);
    expect(amountInCart(cart, "liempo")).toBeUndefined();
  });

  it("changes a line's amount from the cart, keeping the price the customer saw", () => {
    const cart = changeAmount(putLine(EMPTY_CART, tocino, 3), "tocino", 5);

    expect(cart).toEqual([
      { productId: "tocino", name: "Tocino", price: tocino.price, amount: 5 },
    ]);
  });

  it("removes a line, and an emptied cart totals nothing and estimates nothing", () => {
    const cart = removeLine(putLine(EMPTY_CART, ribeye, 375), "ribeye");

    expect(cart).toEqual([]);
    expect(cartTotal(cart)).toEqual({ centavos: 0, estimated: false });
  });

  it("opens the sheet at the cart's amount, or else at the least the Product sells", () => {
    expect(startingAmount(tocino.price, undefined)).toBe(1);
    expect(startingAmount(tocino.price, 4)).toBe(4);
    expect(startingAmount(ribeye.price, undefined)).toBe(125);
    expect(startingAmount(ribeye.price, 375)).toBe(375);
  });

  it("moves a weight picked under an older step onto the nearest step of the new one", () => {
    const coarser = { ...ribeye.price, weightStepGrams: 250 };

    expect(startingAmount(coarser, 375)).toBe(500);
    expect(startingAmount(coarser, 125)).toBe(250);
  });
});

describe("checking a line against the catalog as it stands", () => {
  const [line] = putLine(EMPTY_CART, ribeye, 375);
  if (!line) throw new Error("the cart should hold the line just put in it");
  const priced = (pricePerKgCentavos: number): Product => ({
    ...ribeye,
    price: {
      ...ribeye.price,
      type: "per_weight",
      pricePerKgCentavos,
      weightStepGrams: 125,
      toleranceGrams: 250,
    },
  });

  it("passes a line whose Product is unchanged", () => {
    expect(checkLine(line, ribeye)).toEqual({ kind: "ok" });
  });

  it("takes a lower price without asking", () => {
    expect(checkLine(line, priced(110000))).toEqual({
      kind: "price_fell",
      rateCentavos: 110000,
    });
  });

  it("flags a higher price rather than charging it", () => {
    expect(checkLine(line, priced(130000))).toEqual({
      kind: "price_rose",
      rateCentavos: 130000,
    });
  });

  it("flags a sold-out Product", () => {
    expect(checkLine(line, { ...ribeye, available: false })).toEqual({
      kind: "unavailable",
    });
  });

  it("flags a Product the shop has deleted", () => {
    expect(checkLine(line, undefined)).toEqual({ kind: "unavailable" });
  });

  it("flags a Product whose price type changed, since the line's amount is in the old unit", () => {
    expect(
      checkLine(line, {
        ...ribeye,
        price: { type: "per_unit", unitPriceCentavos: 115000 },
      }),
    ).toEqual({ kind: "unavailable" });
  });
});

describe("refreshing the cart when checkout opens", () => {
  const longganisa: Product = {
    ...tocino,
    id: "longganisa",
    name: "Longganisa",
    price: { type: "per_unit", unitPriceCentavos: 20000 },
  };
  const cart = putLine(
    putLine(putLine(EMPTY_CART, tocino, 2), ribeye, 375),
    longganisa,
    1,
  );

  it("applies lower prices, keeps the price shown for a rise, and keeps sold-out lines", () => {
    const refreshed = refreshCart(cart, [
      { ...tocino, price: { type: "per_unit", unitPriceCentavos: 17000 } },
      {
        ...ribeye,
        price: {
          ...ribeye.price,
          type: "per_weight",
          pricePerKgCentavos: 130000,
          weightStepGrams: 125,
          toleranceGrams: 250,
        },
      },
      { ...longganisa, available: false },
    ]);

    expect(refreshed.cart.map((line) => [line.productId, line.price])).toEqual([
      ["tocino", { type: "per_unit", unitPriceCentavos: 17000 }],
      ["ribeye", ribeye.price],
      ["longganisa", longganisa.price],
    ]);
    expect(refreshed.flags).toEqual({
      ribeye: { kind: "price_rose", rateCentavos: 130000 },
      longganisa: { kind: "unavailable" },
    });
  });

  it("flags a line whose Product is no longer in the catalog", () => {
    expect(refreshCart(cart, [tocino, ribeye]).flags).toEqual({
      longganisa: { kind: "unavailable" },
    });
  });
});

describe("flagging the lines the server refused", () => {
  const cart = putLine(putLine(EMPTY_CART, tocino, 2), ribeye, 375);

  it("flags sold-out and dearer lines the way the refresh does, and leaves the rest", () => {
    expect(
      refusalFlags(cart, [
        { kind: "today_closed" },
        { kind: "unavailable", productId: "tocino" },
        { kind: "price_rose", productId: "ribeye", rateCentavos: 130000 },
        { kind: "unavailable", productId: "removed-since" },
      ]),
    ).toEqual({
      tocino: { kind: "unavailable" },
      ribeye: { kind: "price_rose", rateCentavos: 130000 },
    });
  });

  it("drops a rise the cart already shows", () => {
    expect(
      refusalFlags(cart, [
        { kind: "price_rose", productId: "ribeye", rateCentavos: rateOf(ribeye.price) },
      ]),
    ).toEqual({});
  });
});
