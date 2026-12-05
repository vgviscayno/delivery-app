import { SHOP_PIN } from "@courier/config";
import { describe, expect, it } from "vitest";
import { createMapbox, MapboxError } from "./mapbox";

function fakeMapbox(answer: () => Response) {
  const requested: URL[] = [];
  const fetch = async (url: string) => {
    requested.push(new URL(url));
    return answer();
  };
  return { mapbox: createMapbox({ fetch, token: "pk.test-token" }), requested };
}

function respondWith(body: unknown, status = 200) {
  return () => new Response(JSON.stringify(body), { status });
}

const jupiterStreet = {
  type: "Feature",
  geometry: { type: "Point", coordinates: [121.0244, 14.5547] },
  properties: { full_address: "12 Jupiter Street, Makati, Metro Manila, Philippines" },
};

describe("searchAddresses", () => {
  it("asks Geocoding v6 for permanent results in the Philippines near the Shop pin", async () => {
    const { mapbox, requested } = fakeMapbox(
      respondWith({ type: "FeatureCollection", features: [jupiterStreet] }),
    );

    await expect(mapbox.searchAddresses("12 Jupiter", SHOP_PIN)).resolves.toEqual([
      {
        formattedAddress: "12 Jupiter Street, Makati, Metro Manila, Philippines",
        pin: { latitude: 14.5547, longitude: 121.0244 },
      },
    ]);
    const [url] = requested;
    expect(url?.origin + (url?.pathname ?? "")).toBe(
      "https://api.mapbox.com/search/geocode/v6/forward",
    );
    expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({
      q: "12 Jupiter",
      country: "ph",
      proximity: "120.9842,14.5995",
      permanent: "true",
      access_token: "pk.test-token",
    });
  });
});

const metroManila = {
  type: "Feature",
  geometry: { type: "Point", coordinates: [121.03, 14.56] },
  properties: { name: "Metro Manila", place_formatted: "Philippines" },
};

describe("searchAddresses without a full address", () => {
  it("leaves out a result Mapbox gives no full address for", async () => {
    const { mapbox } = fakeMapbox(
      respondWith({ type: "FeatureCollection", features: [metroManila, jupiterStreet] }),
    );

    await expect(mapbox.searchAddresses("Jupiter", SHOP_PIN)).resolves.toEqual([
      {
        formattedAddress: "12 Jupiter Street, Makati, Metro Manila, Philippines",
        pin: { latitude: 14.5547, longitude: 121.0244 },
      },
    ]);
  });
});

describe("reverseGeocode", () => {
  it("asks Geocoding v6 for the permanent street address at the pin", async () => {
    const { mapbox, requested } = fakeMapbox(
      respondWith({ type: "FeatureCollection", features: [jupiterStreet] }),
    );

    await expect(
      mapbox.reverseGeocode({ latitude: 14.5547, longitude: 121.0244 }),
    ).resolves.toBe("12 Jupiter Street, Makati, Metro Manila, Philippines");
    const [url] = requested;
    expect(url?.origin + (url?.pathname ?? "")).toBe(
      "https://api.mapbox.com/search/geocode/v6/reverse",
    );
    expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({
      longitude: "121.0244",
      latitude: "14.5547",
      types: "address",
      limit: "1",
      permanent: "true",
      access_token: "pk.test-token",
    });
  });

  it("is null when Mapbox has no street address at the pin", async () => {
    const { mapbox } = fakeMapbox(
      respondWith({ type: "FeatureCollection", features: [] }),
    );

    await expect(
      mapbox.reverseGeocode({ latitude: 14.6, longitude: 121.1 }),
    ).resolves.toBeNull();
  });

  it("is null when the feature at the pin carries no full address", async () => {
    const { mapbox } = fakeMapbox(
      respondWith({ type: "FeatureCollection", features: [metroManila] }),
    );

    await expect(
      mapbox.reverseGeocode({ latitude: 14.56, longitude: 121.03 }),
    ).resolves.toBeNull();
  });
});

describe("geocoding failures", () => {
  it("throws, naming the status, when Mapbox refuses the request", async () => {
    const { mapbox } = fakeMapbox(
      respondWith({ message: "Not Authorized - Invalid Token" }, 401),
    );

    await expect(mapbox.searchAddresses("12 Jupiter", SHOP_PIN)).rejects.toThrow(/401/);
    await expect(mapbox.reverseGeocode(SHOP_PIN)).rejects.toThrow(/401/);
  });

  it("throws when the network fails", async () => {
    const { mapbox } = fakeMapbox(() => {
      throw new TypeError("Network request failed");
    });

    await expect(mapbox.searchAddresses("12 Jupiter", SHOP_PIN)).rejects.toThrow(
      "Network request failed",
    );
    await expect(mapbox.reverseGeocode(SHOP_PIN)).rejects.toThrow(
      "Network request failed",
    );
  });
});

describe("roadDistance", () => {
  const home = { latitude: 14.5547, longitude: 121.0244 };

  it("reads the driving distance in metres from Directions", async () => {
    const { mapbox, requested } = fakeMapbox(
      respondWith({ code: "Ok", routes: [{ distance: 7312.4, duration: 1260 }] }),
    );

    await expect(mapbox.roadDistance(SHOP_PIN, home)).resolves.toBe(7312.4);
    const [url] = requested;
    expect(url?.origin + (url?.pathname ?? "")).toBe(
      "https://api.mapbox.com/directions/v5/mapbox/driving/120.9842,14.5995;121.0244,14.5547",
    );
    expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({
      overview: "false",
      access_token: "pk.test-token",
    });
  });

  it.each([
    ["NoRoute", { code: "NoRoute", message: "No route found" }],
    ["an empty route list", { code: "Ok", routes: [] }],
  ])("throws when Directions finds no route: %s", async (_, body) => {
    const { mapbox } = fakeMapbox(respondWith(body));

    await expect(mapbox.roadDistance(SHOP_PIN, home)).rejects.toThrow(MapboxError);
  });

  it("throws on an error response", async () => {
    const { mapbox } = fakeMapbox(respondWith({ message: "Service Unavailable" }, 503));

    await expect(mapbox.roadDistance(SHOP_PIN, home)).rejects.toThrow(/503/);
  });

  it("throws when the network fails", async () => {
    const { mapbox } = fakeMapbox(() => {
      throw new TypeError("Network request failed");
    });

    await expect(mapbox.roadDistance(SHOP_PIN, home)).rejects.toThrow(
      "Network request failed",
    );
  });
});
