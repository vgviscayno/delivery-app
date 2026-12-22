import { fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";
import { describe, expect, it, vi } from "vitest";
import { ORDER, rows } from "./checkout-fakes";
import { OrderScreen } from "./OrderScreen";
import {
  orderRow,
  ordersClient,
  packedRibeyeLine,
  ribeyeLine,
  tapaLine,
} from "./order-fakes";

const open = (client: ReturnType<typeof ordersClient>["client"]) =>
  render(<OrderScreen client={client} orderId={ORDER} onClose={() => {}} />);

const finalOrder = {
  order: rows(
    orderRow({
      courier_status: "assigned",
      status_label: "Packed, driver assigned",
      price_status: "final",
      total_centavos: 95510,
      money_delta_centavos: -3796,
      driver_name: "Dario Cruz",
    }),
  ),
  lines: rows(tapaLine, packedRibeyeLine),
};

describe("an Order's detail", () => {
  it("shows a provisional price as an estimate, with nothing to compare yet", async () => {
    await open(ordersClient().client);

    expect(await screen.findByText("Order received")).toBeTruthy();
    expect(screen.getByText("For delivery on Tue 8 Dec 2026")).toBeTruthy();
    expect(screen.getByText("Ribeye ~333 g")).toBeTruthy();
    expect(screen.getByText("~₱383.06")).toBeTruthy();
    expect(screen.getByText("₱50")).toBeTruthy();
    expect(screen.getByText("~₱993.06")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Price details" })).toBeNull();
    expect(screen.queryByText(/^Driver/)).toBeNull();
  });

  it("keeps a weighed line at its agreed price while the Order is provisional", async () => {
    const { client } = ordersClient({
      lines: rows(tapaLine, packedRibeyeLine, {
        ...ribeyeLine,
        id: "11000000-0000-4000-8000-000000000003",
        product_id: "9d000000-0000-4000-8000-00000000000c",
        name: "Brisket",
      }),
    });
    await open(client);

    expect(await screen.findByText("Ribeye ~333 g")).toBeTruthy();
    expect(screen.getAllByText("~₱383.06")).toHaveLength(2);
    expect(screen.queryByText("₱345.10")).toBeNull();
  });

  it("shows the final price, and expands to what was agreed and what changed", async () => {
    await open(ordersClient(finalOrder).client);

    expect(await screen.findByText("₱955.10")).toBeTruthy();
    expect(screen.getByText("Ribeye 300 g")).toBeTruthy();
    expect(screen.getByText("₱345.10")).toBeTruthy();
    expect(screen.queryByText("−₱37.96")).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "Price details" }));

    expect(screen.getByText("Ordered ~333 g, packed 300 g")).toBeTruthy();
    expect(screen.getByText("~₱383.06 → ₱345.10")).toBeTruthy();
    expect(screen.getByText("No change")).toBeTruthy();
    expect(screen.getByText("Total when you ordered")).toBeTruthy();
    expect(screen.getByText("~₱993.06")).toBeTruthy();
    expect(screen.getAllByText("−₱37.96")).toHaveLength(2);

    await fireEvent.press(screen.getByRole("button", { name: "Price details" }));
    expect(screen.queryByText("Total when you ordered")).toBeNull();
  });

  it("names the driver", async () => {
    await open(ordersClient(finalOrder).client);

    expect(await screen.findByText("Driver: Dario Cruz")).toBeTruthy();
  });
});

describe("Something wrong with this order?", () => {
  const ask = async (client: ReturnType<typeof ordersClient>["client"]) => {
    await open(client);
    await fireEvent.press(
      await screen.findByRole("button", { name: "Something wrong with this order?" }),
    );
  };

  it("shows the Shop phone, which calls the shop when tapped", async () => {
    const openURL = vi.spyOn(Linking, "openURL").mockResolvedValue();
    await ask(ordersClient().client);

    await fireEvent.press(
      await screen.findByRole("button", { name: "Call the shop on 0917 000 0000" }),
    );
    expect(openURL).toHaveBeenCalledWith("tel:+639170000000");
  });

  it("says so when the shop has no phone number yet", async () => {
    await ask(ordersClient({ shopPhone: null }).client);

    expect(
      await screen.findByText("The shop hasn't added a phone number yet."),
    ).toBeTruthy();
  });
});
