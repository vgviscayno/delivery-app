import { useCallback, useEffect, useState } from "react";
import { type CartChange, EMPTY_CART } from "./cart";
import type { SavedCart } from "./cart-store";
import { cartStore } from "./device-storage";

interface Held extends SavedCart {
  readonly owner: string;
  readonly edited: boolean;
}

export function useCart(userId: string | null): {
  cart: SavedCart | null;
  change: CartChange;
  placed: () => void;
} {
  const [held, setHeld] = useState<Held | null>(null);

  const hold = useCallback((owner: string) => {
    let live = true;
    void cartStore.load(owner).then((saved) => {
      if (live) setHeld({ owner, ...saved, edited: false });
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (userId === null) return;
    const release = hold(userId);
    return () => {
      release();
      setHeld(null);
    };
  }, [userId, hold]);

  const change = useCallback<CartChange>(
    (edit) =>
      setHeld(
        (current) => current && { ...current, lines: edit(current.lines), edited: true },
      ),
    [],
  );

  const placed = useCallback(() => {
    if (userId === null) return;
    setHeld((current) => current && { ...current, lines: EMPTY_CART, edited: false });
    void cartStore
      .clear()
      .catch(() => {})
      .then(() => hold(userId));
  }, [userId, hold]);

  useEffect(() => {
    if (held?.edited) {
      void cartStore
        .save(held.owner, { lines: held.lines, idempotencyKey: held.idempotencyKey })
        .catch(() => {});
    }
  }, [held]);

  return { cart: held?.owner === userId ? held : null, change, placed };
}

export function clearCart(): void {
  void cartStore.clear().catch(() => {});
}
