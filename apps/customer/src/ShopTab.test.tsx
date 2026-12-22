import type { AsyncStorage, CourierClient } from "@courier/api-client";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { describe, expect, it, vi } from "vitest";
import {
  fakeClient,
  KEY,
  maps,
  ORDER,
  serverFailed,
  unreachable,
} from "./checkout-fakes";
import { ShopTab } from "./ShopTab";
import { useCart } from "./use-cart";

vi.mock("./PinMap", () => ({ PinMap: () => null }));

vi.mock("./device-storage", async () => {
  const { createCartStore } = await import("./cart-store");
  const values = new Map<string, string>();
  const storage: AsyncStorage = {
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => {
      values.set(key, value);
    },
    removeItem: async (key) => {
      values.delete(key);
    },
  };
  return { cartStore: createCartStore(storage, () => KEY) };
});

function Shop({
  client,
  onPlaced = () => {},
}: {
  client: CourierClient;
  onPlaced?: (orderId: string) => void;
}) {
  const { cart, change, startNewCart, unconfirmed, hold } = useCart("lia");
  return (
    <ShopTab
      client={client}
      maps={maps}
      saved={cart}
      unconfirmed={unconfirmed}
      onCartChange={change}
      onUnconfirmed={hold}
      onPlaced={(orderId) => {
        startNewCart();
        onPlaced(orderId);
      }}
    />
  );
}

describe("a cart whose Order could not be confirmed", () => {
  it("stays frozen behind Try again after the cart is closed and reopened", async () => {
    const client = fakeClient({ failures: [unreachable, serverFailed, unreachable] });
    await render(<Shop client={client} />);

    await fireEvent.press(await screen.findByRole("button", { name: /Tocino/ }));
    await fireEvent.press(await screen.findByRole("button", { name: "One more" }));
    await fireEvent.press(screen.getByRole("button", { name: "Add to cart" }));
    await fireEvent.press(await screen.findByRole("button", { name: "View cart, ₱371" }));
    const place = await screen.findByRole("button", { name: "Place order" });
    await screen.findByLabelText(/^Delivery fee,/);

    vi.useFakeTimers();
    await fireEvent.press(place);
    await vi.runAllTimersAsync();
    vi.useRealTimers();

    await screen.findByText("We couldn't confirm your order. Check your connection.");
    await fireEvent.press(screen.getByRole("button", { name: "Close" }));

    await fireEvent.press(await screen.findByRole("button", { name: /Tocino/ }));
    const update = screen.getByRole("button", { name: "Update cart" });
    expect(update.props.accessibilityState).toMatchObject({ disabled: true });
    expect(
      screen.getByRole("button", { name: "One more" }).props.accessibilityState,
    ).toMatchObject({ disabled: true });
    await fireEvent.press(update);
    await fireEvent.press(screen.getByText("Close"));

    await fireEvent.press(await screen.findByRole("button", { name: "View cart, ₱371" }));
    expect(
      await screen.findByText("We couldn't confirm your order. Check your connection."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    await waitFor(() => expect(client.functions.invoke).toHaveBeenCalledTimes(3));
  });
});

describe("a placed Order", () => {
  it("is handed up by id, and the cart closes behind it", async () => {
    const onPlaced = vi.fn();
    await render(<Shop client={fakeClient({})} onPlaced={onPlaced} />);

    await fireEvent.press(await screen.findByRole("button", { name: /Tocino/ }));
    await fireEvent.press(screen.getByRole("button", { name: /^(Add to|Update) cart$/ }));
    await fireEvent.press(await screen.findByRole("button", { name: /^View cart/ }));
    await screen.findByLabelText(/^Delivery fee,/);
    await fireEvent.press(await screen.findByRole("button", { name: "Place order" }));

    await waitFor(() => expect(onPlaced).toHaveBeenCalledWith(ORDER));
    expect(screen.queryByRole("button", { name: "Place order" })).toBeNull();
  });
});
