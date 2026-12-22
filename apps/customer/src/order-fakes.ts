import type { CourierClient } from "@courier/api-client";
import { fromPartial } from "@total-typescript/shoehorn";
import { vi } from "vitest";

export const ORDER = "0e000000-0000-4000-8000-000000000001";

type Reply = { data: object[] | null; error: object | null };

export const rows = (...data: object[]): Reply => ({ data, error: null });

export const failed: Reply = { data: null, error: { message: "boom", code: "XX000" } };

export const listedRow = (overrides: object = {}) => ({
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
  ...overrides,
});

export const orderRow = (overrides: object = {}) => ({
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
  unit: null,
  landmark: null,
  arrival_contact_name: null,
  arrival_contact_phone: null,
  created_at: "2026-12-08T01:00:00+00:00",
  ...overrides,
});

export const tapaLine = {
  id: "11000000-0000-4000-8000-000000000001",
  line_number: 1,
  product_id: "9d000000-0000-4000-8000-00000000000a",
  name: "Beef tapa",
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
};

export const ribeyeLine = {
  ...tapaLine,
  id: "11000000-0000-4000-8000-000000000002",
  line_number: 2,
  product_id: "9d000000-0000-4000-8000-00000000000b",
  name: "Ribeye",
  price_type: "per_weight",
  unit_price_centavos: null,
  price_per_kg_centavos: 115033,
  tolerance_grams: 50,
  quantity: null,
  estimated_weight_grams: 333,
  provisional_total_centavos: 38306,
  final_total_centavos: null,
  money_delta_centavos: null,
};

export const packedRibeyeLine = {
  ...ribeyeLine,
  packed_weight_grams: 300,
  final_total_centavos: 34510,
  money_delta_centavos: -3796,
  weight_delta_grams: -33,
};

const settingsRow = {
  same_day_cutoff_buffer_minutes: 30,
  delivery_radius_meters: 5000,
  delivery_fee_centavos: 5000,
  shop_phone: "+639170000000",
  qr_ph_image_path: null,
  end_of_day: "16:00:00",
  dark_threshold_minutes: 10,
  time_confirmation_cutoff: null,
  updated_at: "2026-10-25T07:00:00+00:00",
};

export function ordersClient({
  orders = [],
  order = rows(orderRow()),
  lines = rows(tapaLine, ribeyeLine),
  shopPhone = "+639170000000",
}: {
  orders?: Reply[];
  order?: Reply;
  lines?: Reply;
  shopPhone?: string | null;
} = {}) {
  const pages = [...orders];
  const replies: Record<string, () => Reply | undefined> = {
    customer_orders: () => pages.shift(),
    customer_order: () => order,
    customer_line_items: () => lines,
    shop_settings: () => rows({ ...settingsRow, shop_phone: shopPhone }),
    ordering_window: () => rows(),
    shop_closures: () => rows(),
  };
  const rpc = vi.fn((name: string, _args?: object) => Promise.resolve(replies[name]?.()));
  return { client: fromPartial<CourierClient>({ rpc }), rpc };
}
