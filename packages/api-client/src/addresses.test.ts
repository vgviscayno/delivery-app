import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, it, vi } from "vitest";
import {
  deleteAddress,
  fetchAddresses,
  saveAddress,
  setDefaultAddress,
} from "./addresses.js";
import type { CourierClient } from "./client.js";

const HOME_ID = "a0000000-0000-4000-8000-000000000001";
const OFFICE_ID = "a0000000-0000-4000-8000-000000000002";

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
  return { client: fromPartial<CourierClient>({ rpc: call }), rpc: call };
}

const homeRow = {
  id: HOME_ID,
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
  id: OFFICE_ID,
  label: "Office",
  latitude: 14.5869,
  longitude: 121.0614,
  formatted_address: null,
  unit: null,
  landmark: null,
  arrival_contact_name: "Front desk",
  arrival_contact_phone: "+63281234567",
  is_default: false,
  created_at: "2026-11-21T08:00:00+08:00",
};

const home = {
  id: HOME_ID,
  label: "Home",
  pin: { latitude: 14.5547, longitude: 121.0244 },
  formattedAddress: "12 Jupiter St, Makati",
  unit: "Unit 4B",
  landmark: "Green gate",
  arrivalContact: {
    kind: "someone" as const,
    name: "Mila Santos",
    phone: "+639171234567",
  },
  isDefault: true,
};
const office = {
  id: OFFICE_ID,
  label: "Office",
  pin: { latitude: 14.5869, longitude: 121.0614 },
  formattedAddress: null,
  unit: null,
  landmark: null,
  arrivalContact: { kind: "someone" as const, name: "Front desk", phone: "+63281234567" },
  isDefault: false,
};

const rows = (...data: object[]) => ({ data, error: null });
const refusal = {
  data: null,
  error: { message: "only an active customer may use the customer app", code: "PT403" },
};

describe("fetchAddresses", () => {
  it("lists the customer's Addresses in the server's order, the pin as a LatLng and absent parts as null", async () => {
    const { client } = fakeClient({ customer_addresses: rows(homeRow, officeRow) });

    await expect(fetchAddresses(client)).resolves.toEqual([home, office]);
  });

  it("reads an Address that names no Arrival contact as calling the customer", async () => {
    const { client } = fakeClient({
      customer_addresses: rows({
        ...officeRow,
        arrival_contact_name: null,
        arrival_contact_phone: null,
      }),
    });

    await expect(fetchAddresses(client)).resolves.toEqual([
      { ...office, arrivalContact: { kind: "customer" } },
    ]);
  });

  it("refuses an Arrival contact the server sent with a name but no phone", async () => {
    const { client } = fakeClient({
      customer_addresses: rows({ ...officeRow, arrival_contact_phone: null }),
    });

    await expect(fetchAddresses(client)).rejects.toThrow(
      `customer_addresses failed: the server sent no value for the Arrival contact's phone of Address ${OFFICE_ID}`,
    );
  });

  it("is empty when the customer has saved none", async () => {
    const { client } = fakeClient({ customer_addresses: rows() });

    await expect(fetchAddresses(client)).resolves.toEqual([]);
  });

  it("refuses an Address the server sent without its label, naming the read", async () => {
    const { client } = fakeClient({
      customer_addresses: rows(homeRow, { ...officeRow, label: null }),
    });

    await expect(fetchAddresses(client)).rejects.toThrow(
      `customer_addresses failed: the server sent no value for the label of Address ${OFFICE_ID}`,
    );
  });

  it("passes on what the server refused", async () => {
    const { client } = fakeClient({ customer_addresses: refusal });

    await expect(fetchAddresses(client)).rejects.toMatchObject({
      code: "PT403",
      message: expect.stringContaining("only an active customer"),
    });
  });
});

const done = { data: null, error: null };
const gone = {
  data: null,
  error: { message: `there is no Address ${OFFICE_ID}`, code: "P0002" },
};

describe("setDefaultAddress", () => {
  it("makes another Address the default and reads the list back", async () => {
    const { client, rpc } = fakeClient({
      set_default_address: done,
      customer_addresses: rows(
        { ...officeRow, is_default: true },
        { ...homeRow, is_default: false },
      ),
    });

    await expect(setDefaultAddress(client, OFFICE_ID)).resolves.toEqual([
      { ...office, isDefault: true },
      { ...home, isDefault: false },
    ]);
    expect(rpc).toHaveBeenNthCalledWith(1, "set_default_address", { id: OFFICE_ID });
    expect(rpc).toHaveBeenNthCalledWith(2, "customer_addresses");
  });

  it("passes on an Address the server no longer has", async () => {
    const { client, rpc } = fakeClient({ set_default_address: gone });

    await expect(setDefaultAddress(client, OFFICE_ID)).rejects.toMatchObject({
      code: "address_gone",
    });
    expect(rpc).not.toHaveBeenCalledWith("customer_addresses");
  });

  it("passes on what the server refused", async () => {
    const { client } = fakeClient({ set_default_address: refusal });

    await expect(setDefaultAddress(client, OFFICE_ID)).rejects.toMatchObject({
      code: "PT403",
    });
  });
});

describe("deleteAddress", () => {
  it("deletes an Address and reads back the Address the server promoted to default", async () => {
    const { client, rpc } = fakeClient({
      delete_address: done,
      customer_addresses: rows({ ...officeRow, is_default: true }),
    });

    await expect(deleteAddress(client, HOME_ID)).resolves.toEqual([
      { ...office, isDefault: true },
    ]);
    expect(rpc).toHaveBeenNthCalledWith(1, "delete_address", { id: HOME_ID });
  });

  it("passes on an Address the server no longer has", async () => {
    const { client } = fakeClient({ delete_address: gone });

    await expect(deleteAddress(client, OFFICE_ID)).rejects.toMatchObject({
      code: "address_gone",
    });
  });

  it("passes on what the server refused", async () => {
    const { client } = fakeClient({ delete_address: refusal });

    await expect(deleteAddress(client, OFFICE_ID)).rejects.toMatchObject({
      code: "PT403",
    });
  });
});

describe("saveAddress", () => {
  const draft = {
    id: null,
    label: "Office",
    pin: { latitude: 14.5869, longitude: 121.0614 },
    formattedAddress: null,
    unit: null,
    landmark: null,
    arrivalContact: {
      kind: "someone" as const,
      name: "Front desk",
      phone: "(02) 8123 4567",
    },
  };

  it("adds an Address with the Arrival contact phone in E.164, landlines allowed, and reads the list back", async () => {
    const { client, rpc } = fakeClient({
      save_address: { data: OFFICE_ID, error: null },
      customer_addresses: rows(homeRow, officeRow),
    });

    await expect(saveAddress(client, draft)).resolves.toEqual([home, office]);
    expect(rpc).toHaveBeenNthCalledWith(1, "save_address", {
      id: null,
      label: "Office",
      latitude: 14.5869,
      longitude: 121.0614,
      formatted_address: null,
      unit: null,
      landmark: null,
      arrival_contact_name: "Front desk",
      arrival_contact_phone: "+63281234567",
    });
  });

  it("adds an Address that names no Arrival contact, so the driver calls the customer", async () => {
    const { client, rpc } = fakeClient({
      save_address: { data: OFFICE_ID, error: null },
      customer_addresses: rows(officeRow),
    });

    await saveAddress(client, { ...draft, arrivalContact: { kind: "customer" } });
    expect(rpc).toHaveBeenCalledWith(
      "save_address",
      expect.objectContaining({
        arrival_contact_name: null,
        arrival_contact_phone: null,
      }),
    );
  });

  it("edits the Address it names", async () => {
    const { client, rpc } = fakeClient({
      save_address: { data: HOME_ID, error: null },
      customer_addresses: rows(homeRow),
    });

    await saveAddress(client, {
      ...draft,
      id: HOME_ID,
      formattedAddress: "12 Jupiter St, Makati",
      arrivalContact: {
        kind: "someone" as const,
        name: "Mila Santos",
        phone: "0917 123 4567",
      },
    });
    expect(rpc).toHaveBeenCalledWith(
      "save_address",
      expect.objectContaining({
        id: HOME_ID,
        formatted_address: "12 Jupiter St, Makati",
        arrival_contact_phone: "+639171234567",
      }),
    );
  });

  it("refuses an Arrival contact phone that is not Philippine before the server sees it", async () => {
    const { client, rpc } = fakeClient({});

    await expect(
      saveAddress(client, {
        ...draft,
        arrivalContact: { kind: "someone" as const, name: "Mila", phone: "555 0100" },
      }),
    ).rejects.toMatchObject({
      code: "invalid_arrival_contact_phone",
      message: expect.stringContaining("Enter a Philippine number"),
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("says when the Address being edited is no longer saved", async () => {
    const { client } = fakeClient({ save_address: gone });

    await expect(saveAddress(client, { ...draft, id: OFFICE_ID })).rejects.toMatchObject({
      code: "address_gone",
    });
  });

  it("passes on what the server refused", async () => {
    const { client } = fakeClient({ save_address: refusal });

    await expect(saveAddress(client, draft)).rejects.toThrow("only an active customer");
  });
});
