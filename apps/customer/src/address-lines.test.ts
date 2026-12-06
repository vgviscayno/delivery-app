import type { Address } from "@courier/api-client";
import { describe, expect, it } from "vitest";
import { addressLines } from "./address-lines";

const home: Address = {
  id: "a0000000-0000-4000-8000-000000000001",
  label: "Home",
  pin: { latitude: 14.5547, longitude: 121.0244 },
  formattedAddress: "12 Jupiter St, Makati",
  unit: "4B",
  landmark: "Green gate",
  arrivalContact: { kind: "someone", name: "Mila Santos", phone: "+639171234567" },
  isDefault: true,
};

describe("addressLines", () => {
  it("shows the label, the address, the unit and the Arrival contact with a readable number", () => {
    expect(addressLines(home)).toEqual({
      label: "Home",
      writtenAddress: "12 Jupiter St, Makati",
      unit: "Unit or floor: 4B",
      arrivalContact: "Mila Santos · 0917 123 4567",
    });
  });

  it("says the pin and landmark will guide the driver where there is no street address", () => {
    expect(addressLines({ ...home, formattedAddress: null, unit: null })).toMatchObject({
      writtenAddress:
        "No street address here. The pin and landmark will guide the driver.",
      unit: null,
    });
  });

  it("says the driver will call the customer when the Address names no Arrival contact", () => {
    expect(addressLines({ ...home, arrivalContact: { kind: "customer" } })).toMatchObject(
      {
        arrivalContact: "The driver will call you.",
      },
    );
  });

  it("never shows the pin's coordinates", () => {
    const shown = JSON.stringify(addressLines({ ...home, formattedAddress: null }));

    expect(shown).not.toContain("14.5547");
    expect(shown).not.toContain("121.0244");
  });
});
