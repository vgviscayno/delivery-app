import type { LatLng } from "@courier/config";
import { z } from "zod";

type Fetch = (url: string) => Promise<Response>;

export interface AddressMatch {
  readonly formattedAddress: string;
  readonly pin: LatLng;
}

export class MapboxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MapboxError";
  }
}

const MAPBOX_API = "https://api.mapbox.com";

const geocodeFeatures = z.object({
  features: z.array(
    z.object({
      geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
      properties: z.object({ full_address: z.string().optional() }),
    }),
  ),
});

const drivingRoutes = z.object({
  routes: z.array(z.object({ distance: z.number() })).default([]),
});

export function createMapbox({ fetch, token }: { fetch: Fetch; token: string }) {
  async function get(path: string, params: Record<string, string>): Promise<unknown> {
    const query = Object.entries({ ...params, access_token: token })
      .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
      .join("&");
    const response = await fetch(`${MAPBOX_API}${path}?${query}`);
    if (!response.ok)
      throw new MapboxError(`Mapbox answered ${response.status} for ${path}`);
    return response.json();
  }

  return {
    async searchAddresses(query: string, near: LatLng): Promise<AddressMatch[]> {
      const { features } = geocodeFeatures.parse(
        await get("/search/geocode/v6/forward", {
          q: query,
          country: "ph",
          proximity: lngLat(near),
          permanent: "true",
        }),
      );
      return features.flatMap(({ geometry, properties }) =>
        properties.full_address === undefined
          ? []
          : [
              {
                formattedAddress: properties.full_address,
                pin: {
                  latitude: geometry.coordinates[1],
                  longitude: geometry.coordinates[0],
                },
              },
            ],
      );
    },

    async reverseGeocode(pin: LatLng): Promise<string | null> {
      const { features } = geocodeFeatures.parse(
        await get("/search/geocode/v6/reverse", {
          longitude: String(pin.longitude),
          latitude: String(pin.latitude),
          types: "address",
          limit: "1",
          permanent: "true",
        }),
      );
      return features[0]?.properties.full_address ?? null;
    },

    async roadDistance(from: LatLng, to: LatLng): Promise<number> {
      const { routes } = drivingRoutes.parse(
        await get(`/directions/v5/mapbox/driving/${lngLat(from)};${lngLat(to)}`, {
          overview: "false",
        }),
      );
      const [route] = routes;
      if (!route) throw new MapboxError("Mapbox Directions found no driving route");
      return route.distance;
    },
  };
}

function lngLat(point: LatLng): string {
  return `${point.longitude},${point.latitude}`;
}

export type Mapbox = ReturnType<typeof createMapbox>;

export type MapSetup =
  | { readonly kind: "configured"; readonly mapbox: Mapbox }
  | { readonly kind: "unconfigured" };

export function mapSetup(token: string | undefined, fetch: Fetch): MapSetup {
  return token
    ? { kind: "configured", mapbox: createMapbox({ fetch, token }) }
    : { kind: "unconfigured" };
}
