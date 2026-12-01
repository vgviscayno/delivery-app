import { defaultClientConditions, defaultServerConditions } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { conditions: ["@courier/source", ...defaultClientConditions] },
  ssr: { resolve: { conditions: ["@courier/source", ...defaultServerConditions] } },
});
