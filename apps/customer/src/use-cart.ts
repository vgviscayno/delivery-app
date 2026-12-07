import { useCallback, useEffect, useState } from "react";
import type { CartChange } from "./cart";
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

  useEffect(() => {
    if (userId === null) return;
    let live = true;
    void cartStore.load(userId).then((saved) => {
      if (live) setHeld({ owner: userId, ...saved, edited: false });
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

  const placed = useCallback(() => {
    const next = cartStore.fresh();
    setHeld((current) => current && { ...current, ...next, edited: true });
  }, []);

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
