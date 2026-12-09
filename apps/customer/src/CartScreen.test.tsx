import type { CourierClient, OrderSubmission } from "@courier/api-client";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CartScreen } from "./CartScreen";
import { type Cart, EMPTY_CART, putLine } from "./cart";
import {
  fakeClient,
  HOME,
  KEY,
  maps,
  ORDER,
  productRow,
  ribeye,
  serverFailed,
  tocino,
  unreachable,
} from "./checkout-fakes";

vi.mock("./PinMap", () => ({ PinMap: () => null }));

function Checkout({
  client,
  start,
  onPlaced = () => {},
}: {
  client: CourierClient;
  start: Cart;
  onPlaced?: (orderId: string) => void;
}) {
  const [cart, setCart] = useState(start);
  const [unconfirmed, setUnconfirmed] = useState<OrderSubmission | null>(null);
  return (
    <CartScreen
      client={client}
      maps={maps}
      cart={cart}
      idempotencyKey={KEY}
      unconfirmed={unconfirmed}
      onUnconfirmed={setUnconfirmed}
      onChange={(edit) => setCart(edit)}
      onPlaced={onPlaced}
      onClose={() => {}}
    />
  );
}

const twoTocino = putLine(EMPTY_CART, tocino, 2);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("checkout", () => {
  it("delivers to the default Address and charges the fee above the grand total", async () => {
    const client = fakeClient({});
    const onPlaced = vi.fn();
    await render(<Checkout client={client} start={twoTocino} onPlaced={onPlaced} />);

    expect(
      (await screen.findByRole("radio", { name: /Home/ })).props.accessibilityState,
    ).toMatchObject({ checked: true });
    await screen.findByLabelText(/^Delivery fee,/);
    expect(
      screen
        .getAllByLabelText(/^(Items|Delivery fee|Total),/)
        .map((row) => row.props.accessibilityLabel),
    ).toEqual(["Items, ₱371", "Delivery fee, ₱50", "Total, ₱421"]);

    fireEvent.press(screen.getByRole("button", { name: "Place order" }));

    await waitFor(() => expect(onPlaced).toHaveBeenCalledWith(ORDER));
    expect(client.functions.invoke).toHaveBeenCalledWith("submit-order", {
      body: {
        idempotency_key: KEY,
        address_id: HOME,
        lines: [
          {
            product_id: tocino.id,
            price_type: "per_unit",
            amount: 2,
            rate_centavos: 18550,
          },
        ],
      },
    });
  });

  it("asks for an Address first when the customer has none saved", async () => {
    await render(<Checkout client={fakeClient({ addresses: [] })} start={twoTocino} />);

    expect(await screen.findByLabelText("Search for your address")).toBeTruthy();
  });

  it("flags a price that rose since the cart was filled, keeping the price shown", async () => {
    const client = fakeClient({
      products: [
        productRow(tocino),
        productRow(ribeye, { price_per_kg_centavos: 130000 }),
      ],
    });
    await render(<Checkout client={client} start={putLine(twoTocino, ribeye, 500)} />);

    expect(await screen.findByText("Now ₱1,300/kg (was ₱1,150/kg)")).toBeTruthy();
    expect(screen.getByText("~₱575")).toBeTruthy();
  });

  it("shows every refusal at once: a closed today as a banner, lines inline with Remove", async () => {
    const client = fakeClient({
      submitted: {
        failures: [
          { kind: "today_closed" },
          { kind: "unavailable", product_id: tocino.id },
          { kind: "price_rose", product_id: ribeye.id, rate_centavos: 130000 },
        ],
      },
    });
    await render(<Checkout client={client} start={putLine(twoTocino, ribeye, 500)} />);

    fireEvent.press(await screen.findByRole("button", { name: "Place order" }));

    expect(await screen.findByText("We're no longer delivering today.")).toBeTruthy();
    expect(screen.getByText("Sold out")).toBeTruthy();
    expect(screen.getByText("Now ₱1,300/kg (was ₱1,150/kg)")).toBeTruthy();

    fireEvent.press(screen.getByRole("button", { name: "Remove Tocino" }));

    await waitFor(() => expect(screen.queryByText("Sold out")).toBeNull());
    expect(screen.queryByText("Tocino")).toBeNull();
  });

  it("resends a submission whose reply was lost and lands on the placed Order", async () => {
    const client = fakeClient({ failures: [unreachable, serverFailed] });
    const onPlaced = vi.fn();
    await render(<Checkout client={client} start={twoTocino} onPlaced={onPlaced} />);
    const place = await screen.findByRole("button", { name: "Place order" });
    await screen.findByLabelText(/^Delivery fee,/);

    vi.useFakeTimers();
    fireEvent.press(place);
    await vi.runAllTimersAsync();
    vi.useRealTimers();

    await waitFor(() => expect(onPlaced).toHaveBeenCalledWith(ORDER));
    expect(client.functions.invoke).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(/couldn't confirm/i)).toBeNull();
  });

  it("freezes the cart behind Try again when no answer comes, then resends it unchanged", async () => {
    const client = fakeClient({ failures: [unreachable, serverFailed, unreachable] });
    const onPlaced = vi.fn();
    await render(<Checkout client={client} start={twoTocino} onPlaced={onPlaced} />);
    const place = await screen.findByRole("button", { name: "Place order" });
    await screen.findByLabelText(/^Delivery fee,/);

    vi.useFakeTimers();
    fireEvent.press(place);
    await vi.runAllTimersAsync();
    vi.useRealTimers();

    expect(
      await screen.findByText("We couldn't confirm your order. Check your connection."),
    ).toBeTruthy();
    for (const control of [
      screen.getByRole("button", { name: "One more" }),
      screen.getByRole("button", { name: "One fewer" }),
      screen.getByRole("button", { name: "Remove Tocino" }),
      screen.getByRole("radio", { name: /Office/ }),
    ]) {
      expect(control.props.accessibilityState).toMatchObject({ disabled: true });
    }
    expect(screen.queryByRole("button", { name: "Place order" })).toBeNull();

    fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(onPlaced).toHaveBeenCalledWith(ORDER));
    const sent = vi.mocked(client.functions.invoke).mock.calls;
    expect(sent).toHaveLength(4);
    expect(sent[3]).toEqual(sent[0]);
  });

  it("leaves the cart editable after a definite refusal, without resending", async () => {
    const client = fakeClient({
      submitted: {
        failures: [{ kind: "price_rose", product_id: tocino.id, rate_centavos: 19000 }],
      },
    });
    await render(<Checkout client={client} start={twoTocino} />);

    fireEvent.press(await screen.findByRole("button", { name: "Place order" }));

    expect(await screen.findByText("Now ₱190 (was ₱185.50)")).toBeTruthy();
    expect(client.functions.invoke).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/couldn't confirm/i)).toBeNull();
    for (const control of [
      screen.getByRole("button", { name: "One more" }),
      screen.getByRole("button", { name: "Remove Tocino" }),
      screen.getByRole("radio", { name: /Office/ }),
    ]) {
      expect(control.props.accessibilityState).toMatchObject({ disabled: false });
    }
  });

  it("leaves the cart editable when the Address was deleted, without resending", async () => {
    const client = fakeClient({
      failures: [
        () => ({
          message: "Edge Function returned a non-2xx status code",
          context: new Response(JSON.stringify({ error: "Address not found" }), {
            status: 404,
          }),
        }),
      ],
    });
    await render(<Checkout client={client} start={twoTocino} />);

    fireEvent.press(await screen.findByRole("button", { name: "Place order" }));

    expect(await screen.findByText("That Address is no longer saved.")).toBeTruthy();
    expect(client.functions.invoke).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: "Remove Tocino" }).props.accessibilityState,
    ).toMatchObject({ disabled: false });
  });
});
