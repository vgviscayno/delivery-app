---
status: accepted
---

# Tests resolve workspace packages from source

`@courier/config`, `@courier/domain` and `@courier/api-client` point `main`, `types` and `exports` at `dist`, so Metro, `vite build` and `tsc` read built output. Vitest instead reads `src`, through an extra export condition, `@courier/source`, that only the Vitest configs name. An edit to a package shows up in the next single-file test run, with no build first (#152).

**Why an export condition, not `resolve.alias`.** The condition lives in each package's own `package.json`, so a test config names one string instead of a path per package, and a package that depends on another (`api-client` on `domain`, `domain` on `config`) gets the same treatment from the same entry. Builds don't know the condition, so they fall through to `default` and keep reading `dist`.

**Why the name is namespaced.** Vitest passes `resolve.conditions` to its worker's Node as `--conditions`, so a condition applies to every package in `node_modules`, not only ours. A plain `source` broke the customer app's tests: `whatwg-url-minimum`, pulled in by Expo, exports a `source` file it does not publish.

**Why some configs list Vite's default conditions and some don't.** Setting `resolve.conditions` replaces Vite's defaults rather than adding to them, so the console and package configs spread `defaultClientConditions` and `defaultServerConditions` after ours. `mobileTestConfig()` does not, because `vitest-native` already sets the mobile conditions to `react-native` alone and the two lists are merged.

## Consequences

- **`typecheck` still reads `dist`.** TypeScript ignores conditions outside `customConditions`, and `typecheck` depends on `^build` in `turbo.json`.
- **A new workspace package with a `dist` export** takes the same `@courier/source` entry, and a package whose tests import it takes a `vitest.config.ts` naming it.
