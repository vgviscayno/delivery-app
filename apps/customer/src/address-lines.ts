import type { Address, ArrivalContact } from "@courier/api-client";
import { formatPhilippinePhone } from "@courier/domain";

export const NO_STREET_ADDRESS =
  "No street address here. The pin and landmark will guide the driver.";

export interface AddressLines {
  readonly label: string;
  readonly writtenAddress: string;
  readonly unit: string | null;
  readonly arrivalContact: string;
}

export function addressLines(
  address: Pick<Address, "label" | "formattedAddress" | "unit" | "arrivalContact">,
): AddressLines {
  return {
    label: address.label,
    writtenAddress: address.formattedAddress ?? NO_STREET_ADDRESS,
    unit: address.unit && `Unit or floor: ${address.unit}`,
    arrivalContact: arrivalContactLine(address.arrivalContact),
  };
}

function arrivalContactLine(contact: ArrivalContact): string {
  return contact.kind === "someone"
    ? `${contact.name} · ${formatPhilippinePhone(contact.phone)}`
    : "The driver will call you.";
}
