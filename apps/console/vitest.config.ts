import { defaultClientConditions, defaultServerConditions } from "vite";
import { mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

export default mergeConfig(viteConfig, {
  resolve: { conditions: ["@courier/source", ...defaultClientConditions] },
  ssr: { resolve: { conditions: ["@courier/source", ...defaultServerConditions] } },
});
