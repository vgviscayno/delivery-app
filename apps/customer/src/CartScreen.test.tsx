import type { CourierClient } from "@courier/api-client";
import type { Product } from "@courier/domain";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { fromPartial } from "@total-typescript/shoehorn";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CartScreen } from "./CartScreen";
import { type Cart, EMPTY_CART, putLine } from "./cart";
import type { Mapbox, MapSetup } from "./mapbox";

vi.mock("./PinMap", () => ({ PinMap: () => null }));

const ORDER = "0e000000-0000-4000-8000-000000000001";
const KEY = "1d000000-0000-4000-8000-000000000001";

const tocino: Product = {
  id: "9d000000-0000-4000-8000-00000000000a",
  name: "Tocino",
  description: null,
  photoPath: null,
  available: true,
  price: { type: "per_unit", unitPriceCentavos: 18550 },
};

const ribeye: Product = {
  id: "9d000000-0000-4000-8000-00000000000b",
  name: "Ribeye",
  description: null,
  photoPath: null,
  available: true,
  price: {
    type: "per_weight",
    pricePerKgCentavos: 115000,
    weightStepGrams: 250,
    toleranceGrams: 50,
  },
};

const productRow = (product: Product, overrides: object = {}) => ({
  id: product.id,
  name: product.name,
  description: null,
  photo_path: null,
  price_type: product.price.type,
  unit_price_centavos:
    product.price.type === "per_unit" ? product.price.unitPriceCentavos : null,
  price_per_kg_centavos:
    product.price.type === "per_weight" ? product.price.pricePerKgCentavos : null,
  weight_step_grams:
    product.price.type === "per_weight" ? product.price.weightStepGrams : null,
  tolerance_grams:
    product.price.type === "per_weight" ? product.price.toleranceGrams : null,
  available: true,
  ...overrides,
});

const addressRow = (id: string, label: string, isDefault: boolean) => ({
  id,
  label,
  latitude: 14.5551,
  longitude: 121.0247,
  formatted_address: `${label} street, Makati City`,
  unit: null,
  landmark: null,
  arrival_contact_name: null,
  arrival_contact_phone: null,
  is_default: isDefault,
  created_at: "2026-12-01T08:00:00+08:00",
});

const HOME = "ad000000-0000-4000-8000-000000000001";
const OFFICE = "ad000000-0000-4000-8000-000000000002";

const rows = (...data: object[]) => ({ data, error: null });

const settings = {
  shop_settings: rows({
    same_day_cutoff_buffer_minutes: 30,
    delivery_radius_meters: 5000,
    delivery_fee_centavos: 5000,
    shop_phone: "+639170000000",
    qr_ph_image_path: null,
    end_of_day: "16:00:00",
    dark_threshold_minutes: 10,
    time_confirmation_cutoff: null,
    updated_at: "2026-10-25T07:00:00+00:00",
  }),
  ordering_window: rows(),
  shop_closures: rows(),
};

function fakeClient({
  products = [productRow(tocino), productRow(ribeye)],
  addresses = [addressRow(OFFICE, "Office", false), addressRow(HOME, "Home", true)],
  submitted = { order_id: ORDER },
}: {
  products?: object[];
  addresses?: object[];
  submitted?: unknown;
}) {
  const results: Record<string, { data: unknown; error: unknown }> = {
    ...settings,
    customer_addresses: rows(...addresses),
  };
  const tables: Record<string, object[]> = {
    catalog_products: products,
    catalog_categories: [],
    catalog_memberships: [],
  };
  const query = (data: object[]) => {
    const settled = Object.assign(Promise.resolve({ data, error: null }), {
      order: () => settled,
    });
    return settled;
  };
  return fromPartial<CourierClient>({
    rpc: vi.fn((name: string) => Promise.resolve(results[name])),
    from: vi.fn((name: string) => ({ select: () => query(tables[name] ?? []) })),
    functions: { invoke: vi.fn().mockResolvedValue({ data: submitted, error: null }) },
  });
}

const maps: MapSetup = {
  kind: "configured",
  mapbox: fromPartial<Mapbox>({}),
};

function Checkout({
  client,
  start,
  onPlaced = () => {},
}: {
  client: CourierClient;
  start: Cart;
  onPlaced?: (orderId: string) => void;
}) {
  const [cart, setCart] = useState(start);
  return (
    <CartScreen
      client={client}
      maps={maps}
      cart={cart}
      idempotencyKey={KEY}
      onChange={(edit) => setCart(edit)}
      onPlaced={onPlaced}
      onClose={() => {}}
    />
  );
}

const twoTocino = putLine(EMPTY_CART, tocino, 2);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("checkout", () => {
  it("delivers to the default Address and charges the fee above the grand total", async () => {
    const client = fakeClient({});
    const onPlaced = vi.fn();
    await render(<Checkout client={client} start={twoTocino} onPlaced={onPlaced} />);

    expect(
      (await screen.findByRole("radio", { name: /Home/ })).props.accessibilityState,
    ).toMatchObject({ checked: true });
    await screen.findByLabelText(/^Delivery fee,/);
    expect(
      screen
        .getAllByLabelText(/^(Items|Delivery fee|Total),/)
        .map((row) => row.props.accessibilityLabel),
    ).toEqual(["Items, ₱371", "Delivery fee, ₱50", "Total, ₱421"]);

    fireEvent.press(screen.getByRole("button", { name: "Place order" }));

    await waitFor(() => expect(onPlaced).toHaveBeenCalledWith(ORDER));
    expect(client.functions.invoke).toHaveBeenCalledWith("submit-order", {
      body: {
        idempotency_key: KEY,
        address_id: HOME,
        lines: [
          {
            product_id: tocino.id,
            price_type: "per_unit",
            amount: 2,
            rate_centavos: 18550,
          },
        ],
      },
    });
  });

  it("asks for an Address first when the customer has none saved", async () => {
    await render(<Checkout client={fakeClient({ addresses: [] })} start={twoTocino} />);

    expect(await screen.findByLabelText("Search for your address")).toBeTruthy();
  });

  it("flags a price that rose since the cart was filled, keeping the price shown", async () => {
    const client = fakeClient({
      products: [
        productRow(tocino),
        productRow(ribeye, { price_per_kg_centavos: 130000 }),
      ],
    });
    await render(<Checkout client={client} start={putLine(twoTocino, ribeye, 500)} />);

    expect(await screen.findByText("Now ₱1,300/kg (was ₱1,150/kg)")).toBeTruthy();
    expect(screen.getByText("~₱575")).toBeTruthy();
  });

  it("shows every refusal at once: a closed today as a banner, lines inline with Remove", async () => {
    const client = fakeClient({
      submitted: {
        failures: [
          { kind: "today_closed" },
          { kind: "unavailable", product_id: tocino.id },
          { kind: "price_rose", product_id: ribeye.id, rate_centavos: 130000 },
        ],
      },
    });
    await render(<Checkout client={client} start={putLine(twoTocino, ribeye, 500)} />);

    fireEvent.press(await screen.findByRole("button", { name: "Place order" }));

    expect(await screen.findByText("We're no longer delivering today.")).toBeTruthy();
    expect(screen.getByText("Sold out")).toBeTruthy();
    expect(screen.getByText("Now ₱1,300/kg (was ₱1,150/kg)")).toBeTruthy();

    fireEvent.press(screen.getByRole("button", { name: "Remove Tocino" }));

    await waitFor(() => expect(screen.queryByText("Sold out")).toBeNull());
    expect(screen.queryByText("Tocino")).toBeNull();
  });
});
