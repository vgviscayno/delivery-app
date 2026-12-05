import { type LatLng, SHOP_PIN } from "@courier/config";
import { describe, expect, it } from "vitest";
import {
  checkDeliveryArea,
  type DeliveryAreaAnswer,
  deliveryAreaLine,
} from "./delivery-area";

const pin: LatLng = { latitude: 14.5547, longitude: 121.0244 };

function fakeRoadDistance(meters: number) {
  const asked: [LatLng, LatLng][] = [];
  const roadDistance = async (from: LatLng, to: LatLng) => {
    asked.push([from, to]);
    return meters;
  };
  return { roadDistance, asked };
}

describe("checkDeliveryArea", () => {
  it("is inside at exactly the radius, measured by road from the Shop pin", async () => {
    const { roadDistance, asked } = fakeRoadDistance(5000);

    await expect(
      checkDeliveryArea({ pin, radiusMeters: 5000, roadDistance }),
    ).resolves.toEqual({
      kind: "inside",
    });
    expect(asked).toEqual([[SHOP_PIN, pin]]);
  });

  it("is outside past the radius, by the road distance beyond it", async () => {
    const { roadDistance } = fakeRoadDistance(7300);

    await expect(
      checkDeliveryArea({ pin, radiusMeters: 5000, roadDistance }),
    ).resolves.toEqual({
      kind: "outside",
      overByMeters: 2300,
    });
  });

  it("fails closed as unavailable when Directions fails", async () => {
    const roadDistance = async () => {
      throw new Error("Mapbox Directions answered 503");
    };

    await expect(
      checkDeliveryArea({ pin, radiusMeters: 5000, roadDistance }),
    ).resolves.toEqual({
      kind: "unavailable",
    });
  });
});

describe("deliveryAreaLine", () => {
  it.each<[DeliveryAreaAnswer, string]>([
    [{ kind: "inside" }, "We deliver here."],
    [{ kind: "outside", overByMeters: 2300 }, "2.3 km outside the delivery area."],
    [{ kind: "outside", overByMeters: 2301 }, "2.4 km outside the delivery area."],
    [{ kind: "outside", overByMeters: 999.2 }, "1.0 km outside the delivery area."],
    [{ kind: "outside", overByMeters: 449.3 }, "450 m outside the delivery area."],
    [{ kind: "outside", overByMeters: 0.4 }, "1 m outside the delivery area."],
    [{ kind: "unavailable" }, "Couldn't check the delivery area. Try again."],
  ])("tells the customer %o as %s", (answer, line) => {
    expect(deliveryAreaLine(answer)).toBe(line);
  });

  it.each([4000, 7300])(
    "never shows the pin's coordinates (road distance %i m)",
    async (meters) => {
      const answer = await checkDeliveryArea({
        pin,
        radiusMeters: 5000,
        roadDistance: fakeRoadDistance(meters).roadDistance,
      });
      const line = deliveryAreaLine(answer);

      expect(line).not.toContain("14.5547");
      expect(line).not.toContain("121.0244");
      expect(line).not.toMatch(/\d+\.\d{3,}/);
    },
  );
});
