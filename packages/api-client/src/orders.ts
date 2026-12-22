import type { Database, PriceType } from "@courier/domain";
import { ADDRESS_GONE, type ArrivalContact } from "./addresses.js";
import { ApiError, type CourierClient } from "./client.js";
import { type RpcName, required } from "./required.js";

const SUBMIT_ORDER = "submit-order";
const CUSTOMER_ORDER = "customer_order";
const CUSTOMER_ORDERS = "customer_orders";
const CUSTOMER_LINE_ITEMS = "customer_line_items";

type Functions = Database["public"]["Functions"];
type OrderRow = Functions[typeof CUSTOMER_ORDER]["Returns"][number];
type ListedRow = Functions[typeof CUSTOMER_ORDERS]["Returns"][number];
type LineRow = Functions[typeof CUSTOMER_LINE_ITEMS]["Returns"][number];

type LineItemPrice =
  | { readonly type: "per_unit"; readonly unitPriceCentavos: number }
  | {
      readonly type: "per_weight";
      readonly pricePerKgCentavos: number;
    };

interface LineItem {
  readonly productId: string;
  readonly name: string;
  readonly price: LineItemPrice;
  readonly amount: number;
  readonly provisionalTotalCentavos: number;
}

type PackedPrice =
  | Extract<LineItemPrice, { type: "per_unit" }>
  | (Extract<LineItemPrice, { type: "per_weight" }> & {
      readonly packedWeightGrams: number;
    });

interface FinalLineItem extends LineItem {
  readonly price: PackedPrice;
  readonly finalTotalCentavos: number;
  readonly moneyDeltaCentavos: number;
}

interface DeliveryAddress {
  readonly label: string;
  readonly formattedAddress: string | null;
  readonly unit: string | null;
  readonly arrivalContact: ArrivalContact;
}

interface OrderRecord {
  readonly id: string;
  readonly deliveryDay: string;
  readonly statusLabel: string;
  readonly totalCentavos: number;
  readonly deliveryFeeCentavos: number;
  readonly driverName: string | null;
  readonly address: DeliveryAddress;
}

interface ProvisionalOrder extends OrderRecord {
  readonly priceStatus: "provisional";
  readonly lines: readonly LineItem[];
}

export interface FinalOrder extends OrderRecord {
  readonly priceStatus: "final";
  readonly provisionalTotalCentavos: number;
  readonly moneyDeltaCentavos: number;
  readonly lines: readonly FinalLineItem[];
}

export type Order = ProvisionalOrder | FinalOrder;

export interface ListedOrder {
  readonly id: string;
  readonly deliveryDay: string;
  readonly statusLabel: string;
  readonly cancelled: boolean;
  readonly lineCount: number;
  readonly priceStatus: Order["priceStatus"];
  readonly totalCentavos: number;
}

export interface OrdersPage {
  readonly active: readonly ListedOrder[];
  readonly past: readonly ListedOrder[];
  readonly nextPage: string | null;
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
  return toOrder(row, lines.data ?? []);
}

export async function fetchOrders(
  client: CourierClient,
  before: string | null = null,
): Promise<OrdersPage> {
  const { data, error } = await client.rpc(CUSTOMER_ORDERS, { before });
  if (error) throw new ApiError(CUSTOMER_ORDERS, error);

  const rows = data ?? [];
  const listed = rows.map((row) => ({ section: sectionOf(row), order: toListed(row) }));
  const inSection = (section: "active" | "past") =>
    listed.filter((entry) => entry.section === section).map(({ order }) => order);
  return {
    active: inSection("active"),
    past: inSection("past"),
    nextPage: rows[0]?.next_before ?? null,
  };
}

function toListed(row: ListedRow): ListedOrder {
  const field = <T>(value: T | null, what: string) =>
    required(CUSTOMER_ORDERS, value, `${what} of Order ${row.id}`);
  return {
    id: field(row.id, "the id"),
    deliveryDay: field(row.delivery_day, "the delivery day"),
    statusLabel: field(row.status_label, "the status label"),
    cancelled: field(row.courier_status, "the Courier status") === "cancelled",
    lineCount: field(row.line_count, "the line count"),
    priceStatus: priceStatusOf(CUSTOMER_ORDERS, row.price_status),
    totalCentavos: field(row.total_centavos, "the total"),
  };
}

function sectionOf({ section }: ListedRow): "active" | "past" {
  if (section === "active" || section === "past") return section;
  throw new ApiError(CUSTOMER_ORDERS, { message: `unknown section ${section}` });
}

function priceStatusOf(operation: RpcName, status: string | null): Order["priceStatus"] {
  if (status === "provisional" || status === "final") return status;
  throw new ApiError(operation, { message: `unknown price status ${status}` });
}

function toOrder(row: OrderRow, lines: readonly LineRow[]): Order {
  const field = <T>(value: T | null, what: string) =>
    required(CUSTOMER_ORDER, value, `${what} of Order ${row.id}`);
  const record = toRecord(row);
  const priceStatus = priceStatusOf(CUSTOMER_ORDER, row.price_status);
  return priceStatus === "provisional"
    ? { ...record, priceStatus, lines: lines.map(toLineItem) }
    : {
        ...record,
        priceStatus,
        provisionalTotalCentavos: field(
          row.provisional_total_centavos,
          "the provisional total",
        ),
        moneyDeltaCentavos: field(row.money_delta_centavos, "the money delta"),
        lines: lines.map(toFinalLineItem),
      };
}

function toRecord(row: OrderRow): OrderRecord {
  const field = <T>(value: T | null, what: string) =>
    required(CUSTOMER_ORDER, value, `${what} of Order ${row.id}`);
  return {
    id: field(row.id, "the id"),
    deliveryDay: field(row.delivery_day, "the delivery day"),
    statusLabel: field(row.status_label, "the status label"),
    totalCentavos: field(row.total_centavos, "the total"),
    deliveryFeeCentavos: field(row.delivery_fee_centavos, "the Delivery fee"),
    driverName: row.driver_name,
    address: {
      label: field(row.address_label, "the Delivery address label"),
      formattedAddress: row.formatted_address,
      unit: row.unit,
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

function toFinalLineItem(row: LineRow): FinalLineItem {
  const field = <T>(value: T | null, what: string) =>
    required(CUSTOMER_LINE_ITEMS, value, `${what} of line ${row.id}`);
  const line = toLineItem(row);
  return {
    ...line,
    price:
      line.price.type === "per_unit"
        ? line.price
        : {
            ...line.price,
            packedWeightGrams: field(row.packed_weight_grams, "the packed weight"),
          },
    finalTotalCentavos: field(row.final_total_centavos, "the final total"),
    moneyDeltaCentavos: field(row.money_delta_centavos, "the money delta"),
  };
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
