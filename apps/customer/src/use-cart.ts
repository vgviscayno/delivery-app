import type { OrderSubmission } from "@courier/api-client";
import { useCallback, useEffect, useState } from "react";
import type { CartChange } from "./cart";
import type { SavedCart } from "./cart-store";
import { cartStore } from "./device-storage";

interface Held extends SavedCart {
  readonly owner: string;
  readonly edited: boolean;
  readonly unconfirmed: OrderSubmission | null;
}

export function useCart(userId: string | null): {
  cart: SavedCart | null;
  change: CartChange;
  startNewCart: () => void;
  unconfirmed: OrderSubmission | null;
  hold: (submission: OrderSubmission | null) => void;
} {
  const [held, setHeld] = useState<Held | null>(null);

  useEffect(() => {
    if (userId === null) return;
    let live = true;
    void cartStore.load(userId).then((saved) => {
      if (live) setHeld({ owner: userId, ...saved, edited: false, unconfirmed: null });
    });
    return () => {
      live = false;
      setHeld(null);
    };
  }, [userId]);

  const change = useCallback<CartChange>(
    (edit) =>
      setHeld(
        (current) => current && { ...current, lines: edit(current.lines), edited: true },
      ),
    [],
  );

  const startNewCart = useCallback(() => {
    const next = cartStore.fresh();
    setHeld(
      (current) => current && { ...current, ...next, edited: true, unconfirmed: null },
    );
  }, []);

  const hold = useCallback((unconfirmed: OrderSubmission | null) => {
    setHeld((current) => current && { ...current, unconfirmed });
  }, []);

  useEffect(() => {
    if (held?.edited) {
      void cartStore
        .save(held.owner, { lines: held.lines, idempotencyKey: held.idempotencyKey })
        .catch(() => {});
    }
  }, [held]);

  const cart = held?.owner === userId ? held : null;
  return { cart, change, startNewCart, unconfirmed: cart?.unconfirmed ?? null, hold };
}

export function clearCart(): void {
  void cartStore.clear().catch(() => {});
}
