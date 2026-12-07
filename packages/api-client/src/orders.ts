import type { Database } from "@courier/domain";
import { ADDRESS_GONE, type ArrivalContact } from "./addresses.js";
import { ApiError, type CourierClient } from "./client.js";
import { required } from "./required.js";

const SUBMIT_ORDER = "submit-order";
const CUSTOMER_ORDER = "customer_order";
const CUSTOMER_ORDER_LINES = "customer_order_lines";

type Functions = Database["public"]["Functions"];
type OrderRow = Functions[typeof CUSTOMER_ORDER]["Returns"][number];
type LineRow = Functions[typeof CUSTOMER_ORDER_LINES]["Returns"][number];

const PREP_STATUSES = ["received", "preparing", "ready"] as const;
const DELIVERY_STATUSES = [
  "unassigned",
  "assigned",
  "picked_up",
  "delivered",
  "disputed",
  "closed",
  "cancelled",
] as const;

export type PrepStatus = (typeof PREP_STATUSES)[number];
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export type OrderLinePrice =
  | { readonly type: "per_unit"; readonly unitPriceCentavos: number }
  | {
      readonly type: "per_weight";
      readonly pricePerKgCentavos: number;
      readonly toleranceGrams: number;
    };

export interface OrderLine {
  readonly productId: string;
  readonly name: string;
  readonly price: OrderLinePrice;
  readonly amount: number;
  readonly provisionalTotalCentavos: number;
}

export interface DeliveryAddress {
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
  readonly deliveryStatus: DeliveryStatus;
  readonly deliveryFeeCentavos: number;
  readonly address: DeliveryAddress;
  readonly lines: readonly OrderLine[];
}

export interface SubmittedLine {
  readonly productId: string;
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
        amount: line.amount,
        rate_centavos: line.rateCentavos,
      })),
    },
  });
  if (error) throw await refusal(error);

  const result = toSubmitResult(data);
  if (!result) {
    throw new ApiError(SUBMIT_ORDER, { message: "the server's reply could not be read" });
  }
  return result;
}

export async function fetchOrder(client: CourierClient, orderId: string): Promise<Order> {
  const [order, lines] = await Promise.all([
    client.rpc(CUSTOMER_ORDER, { order_id: orderId }),
    client.rpc(CUSTOMER_ORDER_LINES, { order_id: orderId }),
  ]);
  if (order.error) throw new ApiError(CUSTOMER_ORDER, order.error);
  if (lines.error) throw new ApiError(CUSTOMER_ORDER_LINES, lines.error);

  const row = order.data?.[0];
  if (!row)
    throw new ApiError(CUSTOMER_ORDER, { message: "the server returned no Order" });
  return { ...toOrder(row), lines: (lines.data ?? []).map(toOrderLine) };
}

function toOrder(row: OrderRow): Omit<Order, "lines"> {
  const field = <T>(value: T | null, what: string) =>
    required(CUSTOMER_ORDER, value, `${what} of Order ${row.id}`);
  return {
    id: field(row.id, "the id"),
    deliveryDay: field(row.delivery_day, "the delivery day"),
    prepStatus: oneOf(PREP_STATUSES, field(row.prep_status, "the prep status")),
    deliveryStatus: oneOf(
      DELIVERY_STATUSES,
      field(row.delivery_status, "the Delivery status"),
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

function toOrderLine(row: LineRow): OrderLine {
  const field = <T>(value: T | null, what: string) =>
    required(CUSTOMER_ORDER_LINES, value, `${what} of line ${row.id}`);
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

async function refusal(error: { message: string; context?: unknown }): Promise<ApiError> {
  if (error.context instanceof Response) {
    const body = await error.context.json().catch(() => null);
    const message = typeof body?.error === "string" ? body.error : error.message;
    const code = error.context.status === 404 ? ADDRESS_GONE : body?.code;
    return new ApiError(SUBMIT_ORDER, { message, code });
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
