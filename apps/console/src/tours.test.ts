import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, it } from "vitest";
import { hasSeenTour, markTourSeen } from "./tours.js";

function memoryStorage(): () => Storage {
  const items = new Map<string, string>();
  const storage = fromPartial<Storage>({
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  });
  return () => storage;
}

const blocked = (): Storage => {
  throw new DOMException("The operation is insecure.", "SecurityError");
};

describe("whether a tour has been seen", () => {
  it("is remembered per sub-tab", () => {
    const storage = memoryStorage();
    markTourSeen("products", storage);
    expect(hasSeenTour("products", storage)).toBe(true);
    expect(hasSeenTour("categories", storage)).toBe(false);
  });

  it("counts as not seen, without failing, when storage is blocked", () => {
    expect(() => markTourSeen("products", blocked)).not.toThrow();
    expect(hasSeenTour("products", blocked)).toBe(false);
  });
});
