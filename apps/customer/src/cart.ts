import type { SubmitFailure } from "@courier/api-client";
import {
  estimatedPeso,
  formatPeso,
  formatWeight,
  lineTotalCentavos,
  type Price,
  type PriceType,
  type Product,
} from "@courier/domain";

export interface CartLine {
  readonly productId: string;
  readonly name: string;
  readonly price: Price;
  readonly amount: number;
}

export type Cart = readonly CartLine[];

export const EMPTY_CART: Cart = [];

export type CartChange = (change: (cart: Cart) => Cart) => void;

export function putLine(cart: Cart, product: Product, amount: number): Cart {
  const line = {
    productId: product.id,
    name: product.name,
    price: product.price,
    amount,
  };
  return cart.some((l) => l.productId === product.id)
    ? cart.map((l) => (l.productId === product.id ? line : l))
    : [...cart, line];
}

export function changeAmount(cart: Cart, productId: string, amount: number): Cart {
  return cart.map((line) => (line.productId === productId ? { ...line, amount } : line));
}

export function removeLine(cart: Cart, productId: string): Cart {
  return cart.filter((line) => line.productId !== productId);
}

export function amountInCart(cart: Cart, productId: string): number | undefined {
  return cart.find((line) => line.productId === productId)?.amount;
}

type Priced = Pick<CartLine, "price" | "amount">;

export function startingAmount(price: Price, inCart: number | undefined): number {
  if (price.type === "per_unit") return inCart ?? 1;
  const step = price.weightStepGrams;
  return Math.max(Math.round((inCart ?? step) / step), 1) * step;
}

export function amountLabel({ price, amount }: Priced): string {
  return price.type === "per_weight" ? `~${formatWeight(amount)}` : `${amount} ×`;
}

function lineTotal(line: Priced): number {
  return line.price.type === "per_unit"
    ? line.price.unitPriceCentavos * line.amount
    : lineTotalCentavos(line.price.pricePerKgCentavos, line.amount);
}

export function lineTotalLabel(line: Priced): string {
  const centavos = lineTotal(line);
  return line.price.type === "per_weight"
    ? estimatedPeso(centavos)
    : formatPeso(centavos);
}

export function cartTotal(cart: Cart): { centavos: number; estimated: boolean } {
  return {
    centavos: cart.reduce((sum, line) => sum + lineTotal(line), 0),
    estimated: cart.some((line) => line.price.type === "per_weight"),
  };
}

export function cartTotalLabel(cart: Cart): string {
  const { centavos, estimated } = cartTotal(cart);
  return estimated ? estimatedPeso(centavos) : formatPeso(centavos);
}

export type LineCheck =
  | { readonly kind: "ok" }
  | { readonly kind: "price_fell"; readonly rateCentavos: number }
  | { readonly kind: "price_rose"; readonly rateCentavos: number }
  | { readonly kind: "unavailable" };

export function rateOf(price: Price): number {
  return price.type === "per_unit" ? price.unitPriceCentavos : price.pricePerKgCentavos;
}

export function priceAt(price: Price, rateCentavos: number): Price {
  return price.type === "per_unit"
    ? { ...price, unitPriceCentavos: rateCentavos }
    : { ...price, pricePerKgCentavos: rateCentavos };
}

interface LiveRate {
  readonly type: PriceType;
  readonly rateCentavos: number;
}

function compare(line: CartLine, live: LiveRate | null): LineCheck {
  if (live === null || live.type !== line.price.type) return { kind: "unavailable" };
  const shown = rateOf(line.price);
  if (live.rateCentavos > shown)
    return { kind: "price_rose", rateCentavos: live.rateCentavos };
  if (live.rateCentavos < shown)
    return { kind: "price_fell", rateCentavos: live.rateCentavos };
  return { kind: "ok" };
}

export function checkLine(line: CartLine, product: Product | undefined): LineCheck {
  return compare(
    line,
    product?.available
      ? { type: product.price.type, rateCentavos: rateOf(product.price) }
      : null,
  );
}

export type LineFlag = Extract<LineCheck, { kind: "price_rose" | "unavailable" }>;

export type LineFlags = Readonly<Record<string, LineFlag>>;

export function refreshCart(
  cart: Cart,
  products: readonly Product[],
): { cart: Cart; flags: LineFlags } {
  const flags: Record<string, LineFlag> = {};
  const refreshed = cart.map((line) => {
    const check = checkLine(
      line,
      products.find((product) => product.id === line.productId),
    );
    if (check.kind === "price_fell") return withRate(line, check.rateCentavos);
    if (check.kind !== "ok") flags[line.productId] = check;
    return line;
  });
  return { cart: refreshed, flags };
}

export function refusalFlags(cart: Cart, failures: readonly SubmitFailure[]): LineFlags {
  const flags: Record<string, LineFlag> = {};
  for (const failure of failures) {
    if (failure.kind === "today_closed") continue;
    const line = cart.find((candidate) => candidate.productId === failure.productId);
    if (!line) continue;
    const check = compare(
      line,
      failure.kind === "unavailable"
        ? null
        : { type: line.price.type, rateCentavos: failure.rateCentavos },
    );
    if (check.kind === "price_rose" || check.kind === "unavailable") {
      flags[line.productId] = check;
    }
  }
  return flags;
}

function withRate(line: CartLine, rateCentavos: number): CartLine {
  return { ...line, price: priceAt(line.price, rateCentavos) };
}
