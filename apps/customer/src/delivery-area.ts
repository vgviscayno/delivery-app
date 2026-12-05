import { type LatLng, SHOP_PIN } from "@courier/config";

export type DeliveryAreaAnswer =
  | { readonly kind: "inside" }
  | { readonly kind: "outside"; readonly overByMeters: number }
  | { readonly kind: "unavailable" };

interface DeliveryAreaCheck {
  readonly pin: LatLng;
  readonly radiusMeters: number;
  readonly roadDistance: (from: LatLng, to: LatLng) => Promise<number>;
}

export async function checkDeliveryArea({
  pin,
  radiusMeters,
  roadDistance,
}: DeliveryAreaCheck): Promise<DeliveryAreaAnswer> {
  let meters: number;
  try {
    meters = await roadDistance(SHOP_PIN, pin);
  } catch {
    return { kind: "unavailable" };
  }
  if (meters <= radiusMeters) return { kind: "inside" };
  return { kind: "outside", overByMeters: meters - radiusMeters };
}

export function deliveryAreaLine(answer: DeliveryAreaAnswer): string {
  switch (answer.kind) {
    case "inside":
      return "We deliver here.";
    case "outside":
      return `${distanceInWords(answer.overByMeters)} outside the delivery area.`;
    case "unavailable":
      return "Couldn't check the delivery area. Try again.";
  }
}

function distanceInWords(meters: number): string {
  const wholeMeters = Math.ceil(meters);
  if (wholeMeters < 1000) return `${wholeMeters} m`;
  return `${(Math.ceil(meters / 100) / 10).toFixed(1)} km`;
}
