import type { CourierClient } from "@courier/api-client";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { ORDER, rows } from "./checkout-fakes";
import { OrdersTab } from "./OrdersTab";
import { failed, listedRow, ordersClient } from "./order-fakes";

const PAST = "0e000000-0000-4000-8000-000000000002";
const OLDER = "0e000000-0000-4000-8000-000000000003";

function Orders({
  client,
  start = null,
}: {
  client: CourierClient;
  start?: string | null;
}) {
  const [open, setOpen] = useState(start);
  return <OrdersTab client={client} openOrder={open} onOpenOrder={setOpen} />;
}

const delivered = (overrides: object = {}) =>
  listedRow({
    id: PAST,
    delivery_day: "2026-12-01",
    courier_status: "delivered",
    section: "past",
    status_label: "Delivered",
    line_count: 1,
    price_status: "final",
    total_centavos: 61000,
    ...overrides,
  });

const orderButtons = () =>
  screen
    .getAllByRole("button")
    .map((button) => String(button.props.accessibilityLabel))
    .filter((label) => label.includes("2026"));

describe("the Orders tab", () => {
  it("pins Active Orders above Past ones, each with its date, line count, total and label", async () => {
    const { client } = ordersClient({ orders: [rows(listedRow(), delivered())] });
    await render(<Orders client={client} />);

    expect(await screen.findByRole("header", { name: "Active" })).toBeTruthy();
    expect(screen.getByRole("header", { name: "Past" })).toBeTruthy();
    expect(orderButtons()).toEqual([
      "Tue 8 Dec 2026, Order received, 2 items, ~₱993.06",
      "Tue 1 Dec 2026, Delivered, 1 item, ₱610",
    ]);
  });

  it("says so when there are no Orders yet", async () => {
    const { client } = ordersClient({ orders: [rows()] });
    await render(<Orders client={client} />);

    expect(await screen.findByText("No orders yet.")).toBeTruthy();
    expect(screen.queryByRole("header", { name: "Active" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show older orders" })).toBeNull();
  });

  it("loads older Past Orders below the ones shown, until there are none left", async () => {
    const { client, rpc } = ordersClient({
      orders: [
        rows(listedRow({ next_before: PAST }), delivered({ next_before: PAST })),
        rows(delivered({ id: OLDER, delivery_day: "2026-11-30" })),
      ],
    });
    await render(<Orders client={client} />);

    await fireEvent.press(
      await screen.findByRole("button", { name: "Show older orders" }),
    );

    await waitFor(() => expect(orderButtons()).toHaveLength(3));
    expect(orderButtons()[2]).toContain("Mon 30 Nov 2026");
    expect(rpc).toHaveBeenLastCalledWith("customer_orders", { before: PAST });
    expect(screen.queryByRole("button", { name: "Show older orders" })).toBeNull();
  });

  it("lists an Order once when it moved to Past between two pages", async () => {
    const { client } = ordersClient({
      orders: [
        rows(listedRow({ next_before: PAST }), delivered({ next_before: PAST })),
        rows(delivered({ id: ORDER, delivery_day: "2026-12-08" })),
      ],
    });
    await render(<Orders client={client} />);

    await fireEvent.press(
      await screen.findByRole("button", { name: "Show older orders" }),
    );

    await waitFor(() =>
      expect(orderButtons()).toEqual([
        "Tue 1 Dec 2026, Delivered, 1 item, ₱610",
        "Tue 8 Dec 2026, Delivered, 1 item, ₱610",
      ]),
    );
  });

  it("keeps the Orders shown when older ones fail to load, and lets the customer retry", async () => {
    const { client } = ordersClient({
      orders: [
        rows(delivered({ next_before: PAST })),
        failed,
        rows(delivered({ id: OLDER })),
      ],
    });
    await render(<Orders client={client} />);

    await fireEvent.press(
      await screen.findByRole("button", { name: "Show older orders" }),
    );
    expect(await screen.findByText("Something went wrong. Try again.")).toBeTruthy();
    expect(orderButtons()).toHaveLength(1);

    await fireEvent.press(screen.getByRole("button", { name: "Show older orders" }));
    await waitFor(() => expect(orderButtons()).toHaveLength(2));
    expect(screen.queryByText("Something went wrong. Try again.")).toBeNull();
  });

  it("opens an Order from its row, and closing it shows the list", async () => {
    const { client } = ordersClient({ orders: [rows(listedRow()), failed] });
    await render(<Orders client={client} />);

    await fireEvent.press(await screen.findByRole("button", { name: /Order received/ }));
    expect(await screen.findByText("Deliver to Home")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Deliver to Home")).toBeNull();
    expect(orderButtons()).toHaveLength(1);
  });

  it("catches the list up with what the detail showed, keeping older Orders loaded", async () => {
    const { client } = ordersClient({
      orders: [
        rows(listedRow({ next_before: PAST }), delivered({ next_before: PAST })),
        rows(delivered({ id: OLDER, delivery_day: "2026-11-30" })),
        rows(
          listedRow({ status_label: "Packed", next_before: PAST }),
          delivered({ next_before: PAST }),
        ),
      ],
    });
    await render(<Orders client={client} />);
    await fireEvent.press(
      await screen.findByRole("button", { name: "Show older orders" }),
    );
    await waitFor(() => expect(orderButtons()).toHaveLength(3));

    await fireEvent.press(screen.getByRole("button", { name: /Order received/ }));
    await fireEvent.press(await screen.findByRole("button", { name: "Close" }));

    await waitFor(() => expect(orderButtons()[0]).toContain("Packed"));
    expect(orderButtons()).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Show older orders" })).toBeNull();
  });

  it("opens straight onto the Order just placed", async () => {
    const { client, rpc } = ordersClient({ orders: [rows(listedRow())] });
    await render(<Orders client={client} start={ORDER} />);

    expect(await screen.findByText("Deliver to Home")).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("customer_order", { order_id: ORDER });
  });
});
