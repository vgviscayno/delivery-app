import type { LatLng } from "@courier/config";
import {
  type Database,
  PHILIPPINE_PHONE_HINT,
  parsePhilippinePhone,
} from "@courier/domain";
import { ApiError, type CourierClient } from "./client.js";

const CUSTOMER_ADDRESSES = "customer_addresses";
const SET_DEFAULT_ADDRESS = "set_default_address";
const DELETE_ADDRESS = "delete_address";
const SAVE_ADDRESS = "save_address";

const NOT_FOUND = "P0002";

export const INVALID_ARRIVAL_CONTACT_PHONE = "invalid_arrival_contact_phone";
export const ADDRESS_GONE = "address_gone";

type Functions = Database["public"]["Functions"];
type SaveArgs = Functions[typeof SAVE_ADDRESS]["Args"];
type NullableSaveArgs = { [K in keyof SaveArgs]: SaveArgs[K] | null };

type GeneratedRow = Functions[typeof CUSTOMER_ADDRESSES]["Returns"][number];

type CustomerAddressRow = Omit<
  GeneratedRow,
  "formatted_address" | "unit" | "landmark"
> & {
  readonly formatted_address: string | null;
  readonly unit: string | null;
  readonly landmark: string | null;
};

export interface ArrivalContact {
  readonly name: string;
  readonly phone: string;
}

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

  return ((data ?? []) as CustomerAddressRow[]).map(toAddress);
}

export async function saveAddress(
  client: CourierClient,
  draft: AddressDraft,
): Promise<Address[]> {
  const phone = parsePhilippinePhone(draft.arrivalContact.phone);
  if (!phone) {
    throw new ApiError(SAVE_ADDRESS, {
      code: INVALID_ARRIVAL_CONTACT_PHONE,
      message: PHILIPPINE_PHONE_HINT,
    });
  }

  const args: NullableSaveArgs = {
    id: draft.id,
    label: draft.label,
    latitude: draft.pin.latitude,
    longitude: draft.pin.longitude,
    formatted_address: draft.formattedAddress,
    unit: draft.unit,
    landmark: draft.landmark,
    arrival_contact_name: draft.arrivalContact.name,
    arrival_contact_phone: phone,
  };
  return changeThenRead(client, SAVE_ADDRESS, client.rpc(SAVE_ADDRESS, args as SaveArgs));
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
  return {
    id: row.id,
    label: row.label,
    pin: { latitude: row.latitude, longitude: row.longitude },
    formattedAddress: row.formatted_address,
    unit: row.unit,
    landmark: row.landmark,
    arrivalContact: { name: row.arrival_contact_name, phone: row.arrival_contact_phone },
    isDefault: row.is_default,
  };
}
