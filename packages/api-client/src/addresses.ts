import type { LatLng } from "@courier/config";
import type { Database } from "@courier/domain";
import { ApiError, type CourierClient } from "./client.js";
import { ARRIVAL_CONTACT_PHONE, toE164 } from "./phone-rules.js";
import { required } from "./required.js";

const CUSTOMER_ADDRESSES = "customer_addresses";
const SET_DEFAULT_ADDRESS = "set_default_address";
const DELETE_ADDRESS = "delete_address";
const SAVE_ADDRESS = "save_address";

const NOT_FOUND = "P0002";

export const ADDRESS_GONE = "address_gone";

type CustomerAddressRow =
  Database["public"]["Functions"][typeof CUSTOMER_ADDRESSES]["Returns"][number];

export type ArrivalContact =
  | { readonly kind: "customer" }
  | { readonly kind: "someone"; readonly name: string; readonly phone: string };

export interface Address {
  readonly id: string;
  readonly label: string;
  readonly pin: LatLng;
  readonly formattedAddress: string | null;
  readonly unit: string | null;
  readonly landmark: string | null;
  readonly arrivalContact: ArrivalContact;
  readonly isDefault: boolean;
}

export interface AddressDraft extends Omit<Address, "id" | "isDefault"> {
  readonly id: string | null;
}

export async function fetchAddresses(client: CourierClient): Promise<Address[]> {
  const { data, error } = await client.rpc(CUSTOMER_ADDRESSES);
  if (error) throw new ApiError(CUSTOMER_ADDRESSES, error);

  return (data ?? []).map(toAddress);
}

export async function saveAddress(
  client: CourierClient,
  draft: AddressDraft,
): Promise<Address[]> {
  const contact = draft.arrivalContact;
  const [name, phone] =
    contact.kind === "someone"
      ? [contact.name, toE164(SAVE_ADDRESS, contact.phone, ARRIVAL_CONTACT_PHONE)]
      : [null, null];

  const change = client.rpc(SAVE_ADDRESS, {
    id: draft.id,
    label: draft.label,
    latitude: draft.pin.latitude,
    longitude: draft.pin.longitude,
    formatted_address: draft.formattedAddress,
    unit: draft.unit,
    landmark: draft.landmark,
    arrival_contact_name: name,
    arrival_contact_phone: phone,
  });
  return changeThenRead(client, SAVE_ADDRESS, change);
}

export async function setDefaultAddress(
  client: CourierClient,
  id: string,
): Promise<Address[]> {
  return changeThenRead(
    client,
    SET_DEFAULT_ADDRESS,
    client.rpc(SET_DEFAULT_ADDRESS, { id }),
  );
}

export async function deleteAddress(
  client: CourierClient,
  id: string,
): Promise<Address[]> {
  return changeThenRead(client, DELETE_ADDRESS, client.rpc(DELETE_ADDRESS, { id }));
}

async function changeThenRead(
  client: CourierClient,
  operation: string,
  change: PromiseLike<{ error: { message: string; code?: string } | null }>,
): Promise<Address[]> {
  const { error } = await change;
  if (error) {
    throw new ApiError(
      operation,
      error.code === NOT_FOUND ? { ...error, code: ADDRESS_GONE } : error,
    );
  }
  return fetchAddresses(client);
}

function toAddress(row: CustomerAddressRow): Address {
  const id = required(CUSTOMER_ADDRESSES, row.id, "an Address's id");
  const field = <T>(value: T | null, what: string) =>
    required(CUSTOMER_ADDRESSES, value, `${what} of Address ${id}`);
  return {
    id,
    label: field(row.label, "the label"),
    pin: {
      latitude: field(row.latitude, "the latitude"),
      longitude: field(row.longitude, "the longitude"),
    },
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
    isDefault: field(row.is_default, "the default flag"),
  };
}
