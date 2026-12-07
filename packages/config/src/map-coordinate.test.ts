import { describe, expect, it } from "vitest";
import { fromMapCoordinate, toMapCoordinate } from "./map-coordinate.js";

describe("toMapCoordinate", () => {
  it("puts longitude first, the order Mapbox reads, not the order people say", () => {
    expect(toMapCoordinate({ latitude: 14.6, longitude: 121.05 })).toEqual([
      121.05, 14.6,
    ]);
  });
});

describe("fromMapCoordinate", () => {
  it("reads a tap on the map back as latitude and longitude", () => {
    expect(fromMapCoordinate([121.05, 14.6])).toEqual({
      latitude: 14.6,
      longitude: 121.05,
    });
  });
});
