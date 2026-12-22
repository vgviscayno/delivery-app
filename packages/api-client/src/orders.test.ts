import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, it, vi } from "vitest";
import { ADDRESS_GONE } from "./addresses.js";
import type { CourierClient } from "./client.js";
import {
  fetchOrder,
  fetchOrders,
  isOutcomeUnknown,
  type OrderSubmission,
  submitOrder,
} from "./orders.js";

const ORDER = "0e000000-0000-4000-8000-000000000001";
const HOME = "ad000000-0000-4000-8000-000000000001";
const TAPA = "9d000000-0000-4000-8000-00000000000a";
const RIBEYE = "9d000000-0000-4000-8000-00000000000b";
const KEY = "1d000000-0000-4000-8000-000000000001";

function fakeClient({
  invoke = { data: { order_id: ORDER }, error: null },
  rpcs = {},
}: {
  invoke?: { data: unknown; error: unknown };
  rpcs?: Record<string, { data: unknown; error: unknown }>;
}) {
  const functions = { invoke: vi.fn().mockResolvedValue(invoke) };
  const rpc = vi.fn((name: string) => Promise.resolve(rpcs[name]));
  return { client: fromPartial<CourierClient>({ functions, rpc }), functions, rpc };
}

const submission: OrderSubmission = {
  idempotencyKey: KEY,
  addressId: HOME,
  lines: [
    { productId: TAPA, priceType: "per_unit", amount: 2, rateCentavos: 28000 },
    { productId: RIBEYE, priceType: "per_weight", amount: 500, rateCentavos: 115033 },
  ],
};

describe("submitOrder", () => {
  it("sends the cart to the submit-order function and returns the Order placed", async () => {
    const { client, functions } = fakeClient({});

    await expect(submitOrder(client, submission)).resolves.toEqual({
      ok: true,
      orderId: ORDER,
    });
    expect(functions.invoke).toHaveBeenCalledWith("submit-order", {
      body: {
        idempotency_key: KEY,
        address_id: HOME,
        lines: [
          { product_id: TAPA, price_type: "per_unit", amount: 2, rate_centavos: 28000 },
          {
            product_id: RIBEYE,
            price_type: "per_weight",
            amount: 500,
            rate_centavos: 115033,
          },
        ],
      },
    });
  });

  it("returns every reason the Order was refused, so checkout can show them all", async () => {
    const { client } = fakeClient({
      invoke: {
        data: {
          failures: [
            { kind: "today_closed" },
            { kind: "unavailable", product_id: TAPA },
            { kind: "price_rose", product_id: RIBEYE, rate_centavos: 130000 },
          ],
        },
        error: null,
      },
    });

    await expect(submitOrder(client, submission)).resolves.toEqual({
      ok: false,
      failures: [
        { kind: "today_closed" },
        { kind: "unavailable", productId: TAPA },
        { kind: "price_rose", productId: RIBEYE, rateCentavos: 130000 },
      ],
    });
  });

  it("says the Address is gone when it was deleted before submitting", async () => {
    const response = new Response(JSON.stringify({ error: "Address not found" }), {
      status: 404,
    });
    const { client } = fakeClient({
      invoke: {
        data: null,
        error: {
          message: "Edge Function returned a non-2xx status code",
          context: response,
        },
      },
    });

    await expect(submitOrder(client, submission)).rejects.toMatchObject({
      code: ADDRESS_GONE,
    });
  });

  it("refuses a reply it cannot read rather than guessing", async () => {
    const { client } = fakeClient({
      invoke: {
        data: { failures: [{ kind: "price_rose", product_id: RIBEYE }] },
        error: null,
      },
    });

    await expect(submitOrder(client, submission)).rejects.toThrow(/submit-order failed/);
  });
});

describe("isOutcomeUnknown", () => {
  const failed = async (error: unknown) => {
    const { client } = fakeClient({ invoke: { data: null, error } });
    return submitOrder(client, submission).catch((thrown: unknown) => thrown);
  };
  const status = (code: number, body: object) => ({
    message: "Edge Function returned a non-2xx status code",
    context: new Response(JSON.stringify(body), { status: code }),
  });

  it("cannot tell whether the Order was placed when the request never got an answer", async () => {
    const thrown = await failed({
      name: "FunctionsFetchError",
      message: "Failed to send a request to the Edge Function",
      context: new TypeError("Network request failed"),
    });

    expect(isOutcomeUnknown(thrown)).toBe(true);
  });

  it("cannot tell whether the Order was placed when the server failed", async () => {
    expect(isOutcomeUnknown(await failed(status(500, { error: "boom" })))).toBe(true);
    expect(isOutcomeUnknown(await failed(status(503, { error: "busy" })))).toBe(true);
  });

  it("cannot tell whether the Order was placed when the reply was unreadable", async () => {
    const { client } = fakeClient({ invoke: { data: { nonsense: true }, error: null } });
    const thrown = await submitOrder(client, submission).catch(
      (caught: unknown) => caught,
    );

    expect(isOutcomeUnknown(thrown)).toBe(true);
  });

  it("knows no Order was placed when the function refused the submission", async () => {
    expect(isOutcomeUnknown(await failed(status(400, { error: "bad" })))).toBe(false);
    expect(isOutcomeUnknown(await failed(status(401, { error: "who?" })))).toBe(false);
    expect(
      isOutcomeUnknown(await failed(status(403, { code: "PT403", error: "no" }))),
    ).toBe(false);
    expect(
      isOutcomeUnknown(await failed(status(404, { error: "Address not found" }))),
    ).toBe(false);
  });
});

const orderRow = {
  id: ORDER,
  delivery_day: "2026-12-08",
  prep_status: "received",
  courier_status: "unassigned",
  section: "active",
  status_label: "Order received",
  price_status: "provisional",
  total_centavos: 99306,
  provisional_total_centavos: 99306,
  money_delta_centavos: null,
  delivery_fee_centavos: 5000,
  driver_name: null,
  address_label: "Home",
  formatted_address: "12 Jupiter Street, Bel-Air, Makati City",
  unit: "Unit 4B",
  landmark: null,
  arrival_contact_name: null,
  arrival_contact_phone: null,
  created_at: "2026-12-08T01:00:00+00:00",
};

const lineRows = [
  {
    id: "11000000-0000-4000-8000-000000000001",
    line_number: 1,
    product_id: TAPA,
    name: "Beef tapa 500 g",
    price_type: "per_unit",
    unit_price_centavos: 28000,
    price_per_kg_centavos: null,
    tolerance_grams: null,
    quantity: 2,
    estimated_weight_grams: null,
    packed_weight_grams: null,
    provisional_total_centavos: 56000,
    final_total_centavos: 56000,
    money_delta_centavos: 0,
    weight_delta_grams: null,
  },
  {
    id: "11000000-0000-4000-8000-000000000002",
    line_number: 2,
    product_id: RIBEYE,
    name: "Ribeye",
    price_type: "per_weight",
    unit_price_centavos: null,
    price_per_kg_centavos: 115033,
    tolerance_grams: 50,
    quantity: null,
    estimated_weight_grams: 333,
    packed_weight_grams: null,
    provisional_total_centavos: 38306,
    final_total_centavos: null,
    money_delta_centavos: null,
    weight_delta_grams: null,
  },
];

const finalOrderRow = {
  ...orderRow,
  prep_status: "ready",
  courier_status: "assigned",
  status_label: "Packed, driver assigned",
  price_status: "final",
  total_centavos: 95510,
  money_delta_centavos: -3796,
  driver_name: "Dario Cruz",
};

const packedRibeye = {
  ...lineRows[1],
  packed_weight_grams: 300,
  final_total_centavos: 34510,
  money_delta_centavos: -3796,
  weight_delta_grams: -33,
};

describe("fetchOrder", () => {
  it("reads one of the customer's Orders with its line items", async () => {
    const { client, rpc } = fakeClient({
      rpcs: {
        customer_order: { data: [orderRow], error: null },
        customer_line_items: { data: lineRows, error: null },
      },
    });

    await expect(fetchOrder(client, ORDER)).resolves.toEqual({
      id: ORDER,
      deliveryDay: "2026-12-08",
      statusLabel: "Order received",
      priceStatus: "provisional",
      totalCentavos: 99306,
      deliveryFeeCentavos: 5000,
      driverName: null,
      address: {
        label: "Home",
        formattedAddress: "12 Jupiter Street, Bel-Air, Makati City",
        unit: "Unit 4B",
        arrivalContact: { kind: "customer" },
      },
      lines: [
        {
          productId: TAPA,
          name: "Beef tapa 500 g",
          price: { type: "per_unit", unitPriceCentavos: 28000 },
          amount: 2,
          provisionalTotalCentavos: 56000,
        },
        {
          productId: RIBEYE,
          name: "Ribeye",
          price: { type: "per_weight", pricePerKgCentavos: 115033 },
          amount: 333,
          provisionalTotalCentavos: 38306,
        },
      ],
    });
    expect(rpc).toHaveBeenCalledWith("customer_order", { order_id: ORDER });
    expect(rpc).toHaveBeenCalledWith("customer_line_items", { order_id: ORDER });
  });

  it("reads what was packed, and what changed, once the price is final", async () => {
    const { client } = fakeClient({
      rpcs: {
        customer_order: { data: [finalOrderRow], error: null },
        customer_line_items: { data: [lineRows[0], packedRibeye], error: null },
      },
    });

    await expect(fetchOrder(client, ORDER)).resolves.toMatchObject({
      statusLabel: "Packed, driver assigned",
      driverName: "Dario Cruz",
      priceStatus: "final",
      totalCentavos: 95510,
      provisionalTotalCentavos: 99306,
      moneyDeltaCentavos: -3796,
      lines: [
        {
          price: { type: "per_unit", unitPriceCentavos: 28000 },
          finalTotalCentavos: 56000,
          moneyDeltaCentavos: 0,
        },
        {
          price: {
            type: "per_weight",
            pricePerKgCentavos: 115033,
            packedWeightGrams: 300,
          },
          amount: 333,
          provisionalTotalCentavos: 38306,
          finalTotalCentavos: 34510,
          moneyDeltaCentavos: -3796,
        },
      ],
    });
  });

  it("refuses a final price with a line that was never weighed", async () => {
    const { client } = fakeClient({
      rpcs: {
        customer_order: { data: [finalOrderRow], error: null },
        customer_line_items: { data: lineRows, error: null },
      },
    });

    await expect(fetchOrder(client, ORDER)).rejects.toThrow(/customer_line_items failed/);
  });

  it("refuses a price status it does not know", async () => {
    const { client } = fakeClient({
      rpcs: {
        customer_order: { data: [{ ...orderRow, price_status: "guess" }], error: null },
        customer_line_items: { data: lineRows, error: null },
      },
    });

    await expect(fetchOrder(client, ORDER)).rejects.toThrow(/customer_order failed/);
  });

  it("refuses a line item the server sent without its rate", async () => {
    const { client } = fakeClient({
      rpcs: {
        customer_order: { data: [orderRow], error: null },
        customer_line_items: {
          data: [{ ...lineRows[1], price_per_kg_centavos: null }],
          error: null,
        },
      },
    });

    await expect(fetchOrder(client, ORDER)).rejects.toThrow(/customer_line_items failed/);
  });
});

const listedRow = {
  id: ORDER,
  delivery_day: "2026-12-08",
  courier_status: "unassigned",
  section: "active",
  status_label: "Order received",
  line_count: 2,
  price_status: "provisional",
  total_centavos: 99306,
  created_at: "2026-12-08T01:00:00+00:00",
  next_before: null,
};

const cancelledRow = {
  ...listedRow,
  id: "0e000000-0000-4000-8000-000000000002",
  courier_status: "cancelled",
  section: "past",
  status_label: "Cancelled",
  price_status: "final",
};

const listing = (...data: object[]) =>
  fakeClient({ rpcs: { customer_orders: { data, error: null } } });

describe("fetchOrders", () => {
  it("reads the customer's Orders in the sections the server put them in", async () => {
    const { client, rpc } = listing(listedRow, cancelledRow);

    await expect(fetchOrders(client)).resolves.toEqual({
      active: [
        {
          id: ORDER,
          deliveryDay: "2026-12-08",
          statusLabel: "Order received",
          cancelled: false,
          lineCount: 2,
          priceStatus: "provisional",
          totalCentavos: 99306,
        },
      ],
      past: [
        {
          id: cancelledRow.id,
          deliveryDay: "2026-12-08",
          statusLabel: "Cancelled",
          cancelled: true,
          lineCount: 2,
          priceStatus: "final",
          totalCentavos: 99306,
        },
      ],
      nextPage: null,
    });
    expect(rpc).toHaveBeenCalledWith("customer_orders", { before: null });
  });

  it("hands back the cursor of the next page, and asks for that page with it", async () => {
    const { client, rpc } = listing({ ...cancelledRow, next_before: cancelledRow.id });

    const { nextPage } = await fetchOrders(client);
    expect(nextPage).toBe(cancelledRow.id);

    await fetchOrders(client, nextPage);
    expect(rpc).toHaveBeenLastCalledWith("customer_orders", { before: cancelledRow.id });
  });

  it("reads a customer with no Orders as empty, with no next page", async () => {
    await expect(fetchOrders(listing().client)).resolves.toEqual({
      active: [],
      past: [],
      nextPage: null,
    });
  });

  it("refuses an Order without its status label", async () => {
    const { client } = listing({ ...listedRow, status_label: null });

    await expect(fetchOrders(client)).rejects.toThrow(/customer_orders failed/);
  });

  it("refuses a section it does not know rather than hiding the Order", async () => {
    const { client } = listing({ ...listedRow, section: "scheduled" });

    await expect(fetchOrders(client)).rejects.toThrow(/customer_orders failed/);
  });
});
