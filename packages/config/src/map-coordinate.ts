import { type LatLng, SHOP_PIN } from "./shop-pin.js";

export type MapCoordinate = [longitude: number, latitude: number];

export function toMapCoordinate(point: LatLng): MapCoordinate {
  return [point.longitude, point.latitude];
}

export function fromMapCoordinate([longitude, latitude]: MapCoordinate): LatLng {
  return { latitude, longitude };
}

export const SHOP_CAMERA = {
  centerCoordinate: toMapCoordinate(SHOP_PIN),
  zoomLevel: 15,
};
