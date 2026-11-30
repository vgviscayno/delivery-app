import type { Address } from "@courier/api-client";
import { formatPhilippinePhone } from "@courier/domain";

const NO_STREET_ADDRESS =
  "No street address here. The pin and landmark will guide the driver.";

export interface AddressLines {
  readonly label: string;
  readonly writtenAddress: string;
  readonly unit: string | null;
  readonly arrivalContact: string;
}

export function addressLines(address: Address): AddressLines {
  const { name, phone } = address.arrivalContact;
  return {
    label: address.label,
    writtenAddress: address.formattedAddress ?? NO_STREET_ADDRESS,
    unit: address.unit && `Unit or floor: ${address.unit}`,
    arrivalContact: `${name} · ${formatPhilippinePhone(phone)}`,
  };
}
