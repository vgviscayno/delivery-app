import type { CourierClient } from "@courier/api-client";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { useState } from "react";
import { StyleSheet } from "react-native";
import { describe, expect, it } from "vitest";
import { ORDER, rows } from "./checkout-fakes";
import { OrdersTab } from "./OrdersTab";
import { failed, listedRow, ordersClient, type Reply } from "./order-fakes";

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
  return <OrdersTab client={client} openOrderId={open} onOpenOrder={setOpen} />;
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

const heldReply = () => {
  let release: (reply: Reply) => void = () => {};
  const reply = new Promise<Reply>((resolve) => {
    release = resolve;
  });
  return { reply, release: (value: Reply) => act(async () => release(value)) };
};

const firstPage = (active: object = {}) =>
  rows(listedRow({ next_before: PAST, ...active }), delivered({ next_before: PAST }));

const olderPage = (overrides: object = {}) =>
  rows(delivered({ id: OLDER, delivery_day: "2026-11-30", ...overrides }));

const showOlder = async () =>
  fireEvent.press(await screen.findByRole("button", { name: "Show older orders" }));

const openAndClose = async (row: RegExp) => {
  await fireEvent.press(await screen.findByRole("button", { name: row }));
  await fireEvent.press(await screen.findByRole("button", { name: "Close" }));
};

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

  it("fades a Cancelled Order, and no other", async () => {
    const { client } = ordersClient({
      orders: [
        rows(
          delivered(),
          delivered({
            id: OLDER,
            courier_status: "cancelled",
            status_label: "Cancelled",
          }),
        ),
      ],
    });
    await render(<Orders client={client} />);

    const opacityOf = (row: ReturnType<typeof screen.getByRole>) =>
      StyleSheet.flatten(row.props.style).opacity;
    expect(
      opacityOf(await screen.findByRole("button", { name: /Cancelled/ })),
    ).toBeLessThan(1);
    expect(opacityOf(screen.getByRole("button", { name: /Delivered/ }))).toBeUndefined();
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
    expect(
      await screen.findByRole("alert", { name: "Something went wrong. Try again." }),
    ).toBeTruthy();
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

  it("catches every loaded page up with what the detail showed", async () => {
    const { client } = ordersClient({
      orders: [
        firstPage(),
        olderPage(),
        firstPage({ status_label: "Packed" }),
        olderPage({ status_label: "Completed" }),
      ],
    });
    await render(<Orders client={client} />);
    await showOlder();
    await waitFor(() => expect(orderButtons()).toHaveLength(3));

    await openAndClose(/Order received/);

    await waitFor(() => expect(orderButtons()[0]).toContain("Packed"));
    expect(orderButtons()).toHaveLength(3);
    expect(orderButtons()[2]).toContain("Completed");
    expect(screen.queryByRole("button", { name: "Show older orders" })).toBeNull();
  });

  it("keeps an Order that became Past below the first page", async () => {
    const { client } = ordersClient({
      orders: [
        firstPage(),
        olderPage(),
        rows(delivered({ next_before: PAST })),
        rows(
          delivered({ id: ORDER, delivery_day: "2026-12-08" }),
          delivered({ id: OLDER, delivery_day: "2026-11-30" }),
        ),
      ],
    });
    await render(<Orders client={client} />);
    await showOlder();
    await waitFor(() => expect(orderButtons()).toHaveLength(3));

    await openAndClose(/Order received/);

    await waitFor(() =>
      expect(orderButtons()).toEqual([
        "Tue 1 Dec 2026, Delivered, 1 item, ₱610",
        "Tue 8 Dec 2026, Delivered, 1 item, ₱610",
        "Mon 30 Nov 2026, Delivered, 1 item, ₱610",
      ]),
    );
  });

  it("keeps the newer label when older Orders arrive after the list caught up", async () => {
    const older = heldReply();
    const { client } = ordersClient({
      orders: [
        firstPage(),
        older.reply,
        firstPage({ status_label: "Packed" }),
        olderPage(),
      ],
    });
    await render(<Orders client={client} />);
    await showOlder();
    await openAndClose(/Order received/);
    await waitFor(() => expect(orderButtons()[0]).toContain("Packed"));

    await older.release(olderPage());

    await waitFor(() => expect(orderButtons()).toHaveLength(3));
    expect(orderButtons()[0]).toContain("Packed");
  });

  it("keeps older Orders that arrive while the list is catching up", async () => {
    const older = heldReply();
    const catchUp = heldReply();
    const { client } = ordersClient({
      orders: [
        firstPage(),
        older.reply,
        catchUp.reply,
        firstPage({ status_label: "Packed" }),
        olderPage(),
      ],
    });
    await render(<Orders client={client} />);
    await showOlder();
    await openAndClose(/Order received/);
    await older.release(olderPage());
    await waitFor(() => expect(orderButtons()).toHaveLength(3));

    await catchUp.release(firstPage({ status_label: "Packed" }));

    await waitFor(() => expect(orderButtons()[0]).toContain("Packed"));
    expect(orderButtons()).toHaveLength(3);
  });

  it("opens straight onto the Order just placed", async () => {
    const { client, rpc } = ordersClient({ orders: [rows(listedRow())] });
    await render(<Orders client={client} start={ORDER} />);

    expect(await screen.findByText("Deliver to Home")).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("customer_order", { order_id: ORDER });
  });
});
