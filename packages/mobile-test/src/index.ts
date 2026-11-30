import { defineConfig } from "vitest/config";
import { reactNative } from "vitest-native";

export function mobileTestConfig() {
  return defineConfig({
    plugins: [reactNative({ engine: "native", platform: "android" })],
  });
}
