import type { CourierClient } from "@courier/api-client";
import type { Product } from "@courier/domain";
import { fromPartial } from "@total-typescript/shoehorn";
import { vi } from "vitest";
import type { Mapbox, MapSetup } from "./mapbox";

const CATEGORY = "ca000000-0000-4000-8000-000000000001";

export const ORDER = "0e000000-0000-4000-8000-000000000001";
export const KEY = "1d000000-0000-4000-8000-000000000001";

export const tocino: Product = {
  id: "9d000000-0000-4000-8000-00000000000a",
  name: "Tocino",
  description: null,
  photoPath: null,
  available: true,
  price: { type: "per_unit", unitPriceCentavos: 18550 },
};

export const ribeye: Product = {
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

export const productRow = (product: Product, overrides: object = {}) => ({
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

export const HOME = "ad000000-0000-4000-8000-000000000001";
const OFFICE = "ad000000-0000-4000-8000-000000000002";

export const rows = (...data: object[]) => ({ data, error: null });

export const settingsReplies = (shopPhone: string | null = "+639170000000") => ({
  shop_settings: rows({
    same_day_cutoff_buffer_minutes: 30,
    delivery_radius_meters: 5000,
    delivery_fee_centavos: 5000,
    shop_phone: shopPhone,
    qr_ph_image_path: null,
    end_of_day: "16:00:00",
    dark_threshold_minutes: 10,
    time_confirmation_cutoff: null,
    updated_at: "2026-10-25T07:00:00+00:00",
  }),
  ordering_window: rows(),
  shop_closures: rows(),
});

export function fakeClient({
  products = [productRow(tocino), productRow(ribeye)],
  addresses = [addressRow(OFFICE, "Office", false), addressRow(HOME, "Home", true)],
  submitted = { order_id: ORDER },
  failures = [],
}: {
  products?: object[];
  addresses?: object[];
  submitted?: unknown;
  failures?: (() => object)[];
}) {
  const results: Record<string, { data: unknown; error: unknown }> = {
    ...settingsReplies(),
    customer_addresses: rows(...addresses),
  };
  const tables: Record<string, object[]> = {
    catalog_products: products,
    catalog_categories: [{ id: CATEGORY, name: "Pork", position: 1 }],
    catalog_memberships: products.map((product, index) => ({
      category_id: CATEGORY,
      product_id: "id" in product ? product.id : null,
      position: index + 1,
    })),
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
    functions: {
      invoke: failures.reduce(
        (invoke, failure) =>
          invoke.mockImplementationOnce(async () => ({ data: null, error: failure() })),
        vi.fn().mockResolvedValue({ data: submitted, error: null }),
      ),
    },
  });
}

export const unreachable = () => ({
  name: "FunctionsFetchError",
  message: "Failed to send a request to the Edge Function",
  context: new TypeError("Network request failed"),
});

export const serverFailed = () => ({
  message: "Edge Function returned a non-2xx status code",
  context: new Response(JSON.stringify({ error: "boom" }), { status: 500 }),
});

export const maps: MapSetup = {
  kind: "configured",
  mapbox: fromPartial<Mapbox>({}),
};
