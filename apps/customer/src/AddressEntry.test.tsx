import type { CourierClient } from "@courier/api-client";
import type { LatLng } from "@courier/config";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { fromPartial } from "@total-typescript/shoehorn";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddressBook } from "./AddressBook";
import type { Mapbox, MapSetup } from "./mapbox";

const { CORNER } = vi.hoisted(() => ({
  CORNER: { latitude: 14.5562, longitude: 121.0251 },
}));

vi.mock("./PinMap", async () => {
  const { Pressable, Text } = await import("react-native");
  return {
    PinMap: ({ onPlace }: { onPlace: (pin: LatLng) => void }) => (
      <Pressable accessibilityRole="button" onPress={() => onPlace(CORNER)}>
        <Text>Tap the map by the corner</Text>
      </Pressable>
    ),
  };
});

type Result = { data: unknown; error: unknown };

function fakeClient(rpc: Record<string, Result | Result[]>) {
  const calls = new Map<string, number>();
  const call = vi.fn((name: string) => {
    const seen = calls.get(name) ?? 0;
    calls.set(name, seen + 1);
    const fake = rpc[name];
    const result = Array.isArray(fake) ? fake[Math.min(seen, fake.length - 1)] : fake;
    return Promise.resolve(
      result ?? { data: null, error: { message: `no fake for ${name}` } },
    );
  });
  return fromPartial<CourierClient>({ rpc: call });
}

const gate = { latitude: 14.5551, longitude: 121.0247 };
const jupiter = { formattedAddress: "12 Jupiter St, Makati City", pin: gate };

function fakeMapbox(roadMeters = 3000): Mapbox {
  return {
    searchAddresses: vi.fn(async () => [jupiter]),
    reverseGeocode: vi.fn(async () => null),
    roadDistance: vi.fn(async () => roadMeters),
  };
}

const configured = (mapbox: Mapbox): MapSetup => ({ kind: "configured", mapbox });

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

const homeRow = {
  id: "a0000000-0000-4000-8000-000000000001",
  label: "Home",
  latitude: gate.latitude,
  longitude: gate.longitude,
  formatted_address: "12 Jupiter St, Makati City",
  unit: "Unit 4B",
  landmark: "Green gate",
  arrival_contact_name: null,
  arrival_contact_phone: null,
  is_default: true,
  created_at: "2026-11-20T08:00:00+08:00",
};

const button = (name: string) => screen.getByRole("button", { name });
const press = async (name: string) =>
  fireEvent.press(await screen.findByRole("button", { name }));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("adding an Address", () => {
  it("searches, places the pin on the chosen result and saves it with no lookup", async () => {
    const mapbox = fakeMapbox();
    const client = fakeClient({
      ...settings,
      customer_addresses: [rows(), rows(homeRow)],
      save_address: { data: homeRow.id, error: null },
    });
    await render(<AddressBook client={client} maps={configured(mapbox)} />);

    await press("Add address");
    await fireEvent.changeText(
      screen.getByLabelText("Search for your address"),
      "12 Jupiter",
    );
    await press("Search");
    await press("12 Jupiter St, Makati City");

    expect(await screen.findByText("We deliver here.")).toBeTruthy();
    await press("Continue");
    expect(await screen.findByText("12 Jupiter St, Makati City")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Label"), "Home");
    await fireEvent.changeText(
      screen.getByLabelText("Unit, floor or building"),
      "Unit 4B",
    );
    await fireEvent.changeText(screen.getByLabelText("Landmark note"), "Green gate");
    await press("Save address");

    expect(await screen.findByText("The driver will call you.")).toBeTruthy();
    expect(mapbox.searchAddresses).toHaveBeenCalledWith("12 Jupiter", expect.anything());
    expect(mapbox.reverseGeocode).not.toHaveBeenCalled();
    expect(client.rpc).toHaveBeenCalledWith("save_address", {
      id: null,
      label: "Home",
      latitude: gate.latitude,
      longitude: gate.longitude,
      formatted_address: "12 Jupiter St, Makati City",
      unit: "Unit 4B",
      landmark: "Green gate",
      arrival_contact_name: null,
      arrival_contact_phone: null,
    });
    expect(screen.queryByRole("button", { name: "Save address" })).toBeNull();
  });

  it("holds Continue on a dropped pin outside the Delivery area and says how far out it is", async () => {
    const client = fakeClient({ ...settings, customer_addresses: rows() });
    await render(<AddressBook client={client} maps={configured(fakeMapbox(6250))} />);

    await press("Add address");
    await press("Drop a pin instead");
    await press("Tap the map by the corner");

    expect(await screen.findByText("1.3 km outside the delivery area.")).toBeTruthy();
    expect(button("Continue").props.accessibilityState).toMatchObject({ disabled: true });
  });

  it("says a dropped pin has no street address rather than showing where it is", async () => {
    const mapbox = fakeMapbox();
    const client = fakeClient({ ...settings, customer_addresses: rows() });
    await render(<AddressBook client={client} maps={configured(mapbox)} />);

    await press("Add address");
    await press("Drop a pin instead");
    await press("Tap the map by the corner");
    await screen.findByText("We deliver here.");
    await press("Continue");

    expect(
      await screen.findByText(
        "No street address here. The pin and landmark will guide the driver.",
      ),
    ).toBeTruthy();
    expect(mapbox.reverseGeocode).toHaveBeenCalledTimes(1);
    expect(mapbox.reverseGeocode).toHaveBeenCalledWith(CORNER);
    for (const coordinate of ["14.55", "121.02"]) {
      expect(screen.queryAllByText(coordinate, { exact: false })).toEqual([]);
    }
  });
});

describe("editing an Address", () => {
  it("opens at the saved pin, checks it again, and saves a named Arrival contact over it", async () => {
    const mapbox = fakeMapbox();
    const client = fakeClient({
      ...settings,
      customer_addresses: rows(homeRow),
      save_address: { data: homeRow.id, error: null },
    });
    await render(<AddressBook client={client} maps={configured(mapbox)} />);

    await press("Edit Home");
    expect(await screen.findByText("We deliver here.")).toBeTruthy();
    expect(mapbox.roadDistance).toHaveBeenCalledWith(expect.anything(), gate);
    await press("Continue");

    expect(await screen.findByDisplayValue("Green gate")).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Someone else" }));
    await fireEvent.changeText(
      screen.getByLabelText("Arrival contact name"),
      "Mila Santos",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Arrival contact phone"),
      "0917 123 4567",
    );
    await press("Save address");

    await waitFor(() =>
      expect(client.rpc).toHaveBeenCalledWith(
        "save_address",
        expect.objectContaining({
          id: homeRow.id,
          formatted_address: "12 Jupiter St, Makati City",
          arrival_contact_name: "Mila Santos",
          arrival_contact_phone: "+639171234567",
        }),
      ),
    );
    expect(mapbox.reverseGeocode).not.toHaveBeenCalled();
  });
});

describe("without a Mapbox token", () => {
  it("says the map is not configured and still lists the Addresses", async () => {
    const client = fakeClient({ customer_addresses: rows(homeRow) });
    await render(<AddressBook client={client} maps={{ kind: "unconfigured" }} />);

    await press("Add address");

    expect(
      await screen.findByText(
        "EXPO_PUBLIC_MAPBOX_TOKEN is not set, so the map is not configured.",
      ),
    ).toBeTruthy();
    await press("Back");
    expect(await screen.findByText("Home")).toBeTruthy();
  });
});
