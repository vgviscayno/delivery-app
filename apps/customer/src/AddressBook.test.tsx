import { ADDRESS_GONE, ApiError, type CourierClient } from "@courier/api-client";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { fromPartial } from "@total-typescript/shoehorn";
import { Alert } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddressBook } from "./AddressBook";
import { customerMessage } from "./customer-message";

vi.mock("./PinMap", () => ({ PinMap: () => null }));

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

function confirmEveryDelete() {
  return vi.spyOn(Alert, "alert").mockImplementation((_title, _message, buttons) => {
    buttons?.find((button) => button.text === "Delete")?.onPress?.();
  });
}

const homeRow = {
  id: "a0000000-0000-4000-8000-000000000001",
  label: "Home",
  latitude: 14.5547,
  longitude: 121.0244,
  formatted_address: "12 Jupiter St, Makati",
  unit: "Unit 4B",
  landmark: "Green gate",
  arrival_contact_name: "Mila Santos",
  arrival_contact_phone: "+639171234567",
  is_default: true,
  created_at: "2026-11-20T08:00:00+08:00",
};
const officeRow = {
  id: "a0000000-0000-4000-8000-000000000002",
  label: "Office",
  latitude: 14.5869,
  longitude: 121.0614,
  formatted_address: "8 Ortigas Ave, Pasig",
  unit: null,
  landmark: null,
  arrival_contact_name: "Front desk",
  arrival_contact_phone: "+63281234567",
  is_default: false,
  created_at: "2026-11-21T08:00:00+08:00",
};
const gymRow = {
  id: "a0000000-0000-4000-8000-000000000003",
  label: "Gym",
  latitude: 14.5176,
  longitude: 121.0509,
  formatted_address: "3 Lawton Ave, Taguig",
  unit: null,
  landmark: null,
  arrival_contact_name: "Mila Santos",
  arrival_contact_phone: "+639171234567",
  is_default: false,
  created_at: "2026-11-22T08:00:00+08:00",
};

const rows = (...data: object[]) => ({ data, error: null });
const done = { data: null, error: null };
const button = (name: string) => screen.getByRole("button", { name });
const queryButton = (name: string) => screen.queryByRole("button", { name });
const toTwoPlaces = (degrees: number) => String(Math.trunc(degrees * 100) / 100);
const labelsAndBadges = () =>
  screen
    .getAllByText(/^(Home|Office|Gym|Default)$/)
    .map((text) => String(text.props.children));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AddressBook", () => {
  it("says so when the customer has saved no Addresses", async () => {
    const client = fakeClient({ customer_addresses: rows() });

    await render(<AddressBook client={client} maps={{ kind: "unconfigured" }} />);

    expect(await screen.findByText("No saved Addresses yet.")).toBeTruthy();
  });

  it("shows the Address the server promoted as the default once the default is deleted", async () => {
    const confirm = confirmEveryDelete();
    const client = fakeClient({
      customer_addresses: [
        rows(homeRow, officeRow, gymRow),
        rows({ ...officeRow, is_default: true }, gymRow),
      ],
      delete_address: done,
    });
    await render(<AddressBook client={client} maps={{ kind: "unconfigured" }} />);

    await fireEvent.press(await screen.findByRole("button", { name: "Delete Home" }));

    await waitFor(() => expect(screen.queryByText("Home")).toBeNull());
    expect(confirm).toHaveBeenCalledWith(
      "Delete Home?",
      expect.any(String),
      expect.any(Array),
    );
    expect(client.rpc).toHaveBeenCalledWith("delete_address", { id: homeRow.id });
    expect(labelsAndBadges()).toEqual(["Office", "Default", "Gym"]);
    expect(queryButton("Make Office the default")).toBeNull();
    expect(button("Make Gym the default")).toBeTruthy();
  });

  it("moves the Default badge to the Address made the default and offers it back to the old one", async () => {
    const client = fakeClient({
      customer_addresses: [
        rows(homeRow, officeRow),
        rows({ ...officeRow, is_default: true }, { ...homeRow, is_default: false }),
      ],
      set_default_address: done,
    });
    await render(<AddressBook client={client} maps={{ kind: "unconfigured" }} />);

    await fireEvent.press(
      await screen.findByRole("button", { name: "Make Office the default" }),
    );

    expect(
      await screen.findByRole("button", { name: "Make Home the default" }),
    ).toBeTruthy();
    expect(client.rpc).toHaveBeenCalledWith("set_default_address", { id: officeRow.id });
    expect(labelsAndBadges()).toEqual(["Office", "Default", "Home"]);
    expect(queryButton("Make Office the default")).toBeNull();
  });

  it("tells the customer a change failed and shows the list read again", async () => {
    const confirm = confirmEveryDelete();
    const gone = { message: `there is no Address ${officeRow.id}`, code: "P0002" };
    const client = fakeClient({
      customer_addresses: [rows(homeRow, officeRow), rows(homeRow)],
      delete_address: { data: null, error: gone },
    });
    await render(<AddressBook client={client} maps={{ kind: "unconfigured" }} />);

    await fireEvent.press(await screen.findByRole("button", { name: "Delete Office" }));

    const notice = customerMessage(
      new ApiError("delete_address", { ...gone, code: ADDRESS_GONE }),
    );
    expect(await screen.findByRole("alert", { name: notice })).toBeTruthy();
    expect(confirm).toHaveBeenCalledWith(
      "Delete Office?",
      expect.any(String),
      expect.any(Array),
    );
    await waitFor(() => expect(screen.queryByText("Office")).toBeNull());
    expect(labelsAndBadges()).toEqual(["Home", "Default"]);
  });

  it("loads the list again when the customer asks after it failed to load", async () => {
    const client = fakeClient({
      customer_addresses: [
        { data: null, error: { message: "Network request failed" } },
        rows(homeRow),
      ],
    });
    await render(<AddressBook client={client} maps={{ kind: "unconfigured" }} />);

    await fireEvent.press(await screen.findByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Home")).toBeTruthy();
    expect(queryButton("Try again")).toBeNull();
  });

  it("leaves a refused account to the sign-in screen instead of showing a notice", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const client = fakeClient({
      customer_addresses: rows(homeRow, officeRow),
      set_default_address: {
        data: null,
        error: {
          message: "only an active customer may use the customer app",
          code: "PT403",
        },
      },
    });
    await render(<AddressBook client={client} maps={{ kind: "unconfigured" }} />);

    await fireEvent.press(
      await screen.findByRole("button", { name: "Make Office the default" }),
    );

    await screen.findByRole("button", {
      name: "Make Office the default",
      disabled: false,
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("never shows an Address's coordinates", async () => {
    const client = fakeClient({ customer_addresses: rows(homeRow, officeRow, gymRow) });
    await render(<AddressBook client={client} maps={{ kind: "unconfigured" }} />);
    await screen.findByText("Gym");

    for (const { latitude, longitude } of [homeRow, officeRow, gymRow]) {
      for (const coordinate of [latitude, longitude].map(toTwoPlaces)) {
        expect(screen.queryAllByText(coordinate, { exact: false })).toEqual([]);
        expect(screen.queryAllByLabelText(coordinate, { exact: false })).toEqual([]);
      }
    }
  });
});
