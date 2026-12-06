import {
  fromMapCoordinate,
  type LatLng,
  MAP_STYLE_JSON,
  SHOP_CAMERA,
  SHOP_PIN,
  toMapCoordinate,
} from "@courier/config";
import { Camera, CircleLayer, MapView, ShapeSource } from "@rnmapbox/maps";
import { StyleSheet } from "react-native";

function pointAt(at: LatLng) {
  return {
    type: "Feature" as const,
    properties: {},
    geometry: { type: "Point" as const, coordinates: toMapCoordinate(at) },
  };
}

const SHOP_POINT = pointAt(SHOP_PIN);

export function PinMap({
  pin,
  onPlace,
}: {
  pin: LatLng | null;
  onPlace: (pin: LatLng) => void;
}) {
  return (
    <MapView
      style={styles.map}
      styleJSON={MAP_STYLE_JSON}
      scaleBarEnabled={false}
      accessibilityLabel="Map. Tap where the driver should stop."
      onPress={(feature) => {
        const [longitude, latitude] = feature.geometry.coordinates;
        if (longitude === undefined || latitude === undefined) return;
        onPlace(fromMapCoordinate([longitude, latitude]));
      }}
    >
      <Camera
        defaultSettings={
          pin ? { centerCoordinate: toMapCoordinate(pin), zoomLevel: 17 } : SHOP_CAMERA
        }
      />
      <ShapeSource id="shop-pin" shape={SHOP_POINT}>
        <CircleLayer
          id="shop-pin"
          style={{
            circleRadius: 6,
            circleColor: "#d9480f",
            circleStrokeColor: "#ffffff",
            circleStrokeWidth: 2,
          }}
        />
      </ShapeSource>
      {pin ? (
        <ShapeSource id="address-pin" shape={pointAt(pin)}>
          <CircleLayer
            id="address-pin"
            style={{
              circleRadius: 10,
              circleColor: "#1f5fbf",
              circleStrokeColor: "#ffffff",
              circleStrokeWidth: 3,
            }}
          />
        </ShapeSource>
      ) : null}
    </MapView>
  );
}

const styles = StyleSheet.create({
  map: { flex: 1, minHeight: 320 },
});
