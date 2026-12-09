import type { Database, PriceType } from "@courier/domain";
import { ADDRESS_GONE, type ArrivalContact } from "./addresses.js";
import { ApiError, type CourierClient } from "./client.js";
import { required } from "./required.js";

const SUBMIT_ORDER = "submit-order";
const CUSTOMER_ORDER = "customer_order";
const CUSTOMER_LINE_ITEMS = "customer_line_items";

type Functions = Database["public"]["Functions"];
type OrderRow = Functions[typeof CUSTOMER_ORDER]["Returns"][number];
type LineRow = Functions[typeof CUSTOMER_LINE_ITEMS]["Returns"][number];

const PREP_STATUSES = ["received", "preparing", "ready"] as const;
const COURIER_STATUSES = [
  "unassigned",
  "assigned",
  "picked_up",
  "delivered",
  "disputed",
  "closed",
  "cancelled",
] as const;

type PrepStatus = (typeof PREP_STATUSES)[number];
type CourierStatus = (typeof COURIER_STATUSES)[number];

type LineItemPrice =
  | { readonly type: "per_unit"; readonly unitPriceCentavos: number }
  | {
      readonly type: "per_weight";
      readonly pricePerKgCentavos: number;
      readonly toleranceGrams: number;
    };

interface LineItem {
  readonly productId: string;
  readonly name: string;
  readonly price: LineItemPrice;
  readonly amount: number;
  readonly provisionalTotalCentavos: number;
}

interface DeliveryAddress {
  readonly label: string;
  readonly formattedAddress: string | null;
  readonly unit: string | null;
  readonly landmark: string | null;
  readonly arrivalContact: ArrivalContact;
}

export interface Order {
  readonly id: string;
  readonly deliveryDay: string;
  readonly prepStatus: PrepStatus;
  readonly courierStatus: CourierStatus;
  readonly deliveryFeeCentavos: number;
  readonly address: DeliveryAddress;
  readonly lines: readonly LineItem[];
}

interface SubmittedLine {
  readonly productId: string;
  readonly priceType: PriceType;
  readonly amount: number;
  readonly rateCentavos: number;
}

export interface OrderSubmission {
  readonly idempotencyKey: string;
  readonly addressId: string;
  readonly lines: readonly SubmittedLine[];
}

export type SubmitFailure =
  | { readonly kind: "today_closed" }
  | { readonly kind: "unavailable"; readonly productId: string }
  | {
      readonly kind: "price_rose";
      readonly productId: string;
      readonly rateCentavos: number;
    };

export type SubmitResult =
  | { readonly ok: true; readonly orderId: string }
  | { readonly ok: false; readonly failures: readonly SubmitFailure[] };

export async function submitOrder(
  client: CourierClient,
  submission: OrderSubmission,
): Promise<SubmitResult> {
  const { data, error } = await client.functions.invoke<unknown>(SUBMIT_ORDER, {
    body: {
      idempotency_key: submission.idempotencyKey,
      address_id: submission.addressId,
      lines: submission.lines.map((line) => ({
        product_id: line.productId,
        price_type: line.priceType,
        amount: line.amount,
        rate_centavos: line.rateCentavos,
      })),
    },
  });
  if (error) throw await submitError(error);

  const result = toSubmitResult(data);
  if (!result) {
    throw new ApiError(SUBMIT_ORDER, { message: "the server's reply could not be read" });
  }
  return result;
}

export function isOutcomeUnknown(error: unknown): boolean {
  return !(error instanceof SubmitRefused);
}

export async function fetchOrder(client: CourierClient, orderId: string): Promise<Order> {
  const [order, lines] = await Promise.all([
    client.rpc(CUSTOMER_ORDER, { order_id: orderId }),
    client.rpc(CUSTOMER_LINE_ITEMS, { order_id: orderId }),
  ]);
  if (order.error) throw new ApiError(CUSTOMER_ORDER, order.error);
  if (lines.error) throw new ApiError(CUSTOMER_LINE_ITEMS, lines.error);

  const row = order.data?.[0];
  if (!row)
    throw new ApiError(CUSTOMER_ORDER, { message: "the server returned no Order" });
  return { ...toOrder(row), lines: (lines.data ?? []).map(toLineItem) };
}

function toOrder(row: OrderRow): Omit<Order, "lines"> {
  const field = <T>(value: T | null, what: string) =>
    required(CUSTOMER_ORDER, value, `${what} of Order ${row.id}`);
  return {
    id: field(row.id, "the id"),
    deliveryDay: field(row.delivery_day, "the delivery day"),
    prepStatus: oneOf(PREP_STATUSES, field(row.prep_status, "the prep status")),
    courierStatus: oneOf(
      COURIER_STATUSES,
      field(row.courier_status, "the Courier status"),
    ),
    deliveryFeeCentavos: field(row.delivery_fee_centavos, "the Delivery fee"),
    address: {
      label: field(row.address_label, "the Delivery address label"),
      formattedAddress: row.formatted_address,
      unit: row.unit,
      landmark: row.landmark,
      arrivalContact:
        row.arrival_contact_name === null && row.arrival_contact_phone === null
          ? { kind: "customer" }
          : {
              kind: "someone",
              name: field(row.arrival_contact_name, "the Arrival contact's name"),
              phone: field(row.arrival_contact_phone, "the Arrival contact's phone"),
            },
    },
  };
}

function toLineItem(row: LineRow): LineItem {
  const field = <T>(value: T | null, what: string) =>
    required(CUSTOMER_LINE_ITEMS, value, `${what} of line ${row.id}`);
  const perUnit = field(row.price_type, "the price type") === "per_unit";
  return {
    productId: field(row.product_id, "the Product"),
    name: field(row.name, "the name"),
    price: perUnit
      ? {
          type: "per_unit",
          unitPriceCentavos: field(row.unit_price_centavos, "the price"),
        }
      : {
          type: "per_weight",
          pricePerKgCentavos: field(row.price_per_kg_centavos, "the price per kg"),
          toleranceGrams: field(row.tolerance_grams, "the tolerance"),
        },
    amount: perUnit
      ? field(row.quantity, "the quantity")
      : field(row.estimated_weight_grams, "the estimated weight"),
    provisionalTotalCentavos: field(
      row.provisional_total_centavos,
      "the provisional total",
    ),
  };
}

function oneOf<T extends string>(allowed: readonly T[], value: string): T {
  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) {
    throw new ApiError(CUSTOMER_ORDER, {
      message: `the server sent an unknown status ${value}`,
    });
  }
  return match;
}

class SubmitRefused extends ApiError {}

async function submitError(error: {
  message: string;
  context?: unknown;
}): Promise<ApiError> {
  if (error.context instanceof Response) {
    const body = await error.context.json().catch(() => null);
    const message = typeof body?.error === "string" ? body.error : error.message;
    const code = error.context.status === 404 ? ADDRESS_GONE : body?.code;
    return error.context.status < 500
      ? new SubmitRefused(SUBMIT_ORDER, { message, code })
      : new ApiError(SUBMIT_ORDER, { message, code });
  }
  return new ApiError(SUBMIT_ORDER, error);
}

function toSubmitResult(data: unknown): SubmitResult | null {
  if (!isRecord(data)) return null;
  if (typeof data.order_id === "string") return { ok: true, orderId: data.order_id };
  if (!Array.isArray(data.failures)) return null;

  const failures = data.failures.map(toFailure);
  return failures.every((failure) => failure !== null) ? { ok: false, failures } : null;
}

function toFailure(wire: unknown): SubmitFailure | null {
  if (!isRecord(wire)) return null;
  const { kind, product_id: productId, rate_centavos: rateCentavos } = wire;
  if (kind === "today_closed") return { kind };
  if (typeof productId !== "string") return null;
  if (kind === "unavailable") return { kind, productId };
  if (kind === "price_rose" && typeof rateCentavos === "number") {
    return { kind, productId, rateCentavos };
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
