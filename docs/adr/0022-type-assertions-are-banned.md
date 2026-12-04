---
status: accepted
---

# Type assertions are banned

Code outside generated files carries no `as` assertion apart from `as const`, and no non-null `!` (#148). Biome enforces both: `nursery/noUnsafeTypeAssertion` and `style/noNonNullAssertion` are errors in `biome.jsonc`.

**Why a built-in rule, not a GritQL plugin.** Biome 2.5.14 ships `noUnsafeTypeAssertion`. A planted file showed it flags every assertion, widening ones like `"a" as string` included, and both halves of `as unknown as X`, while leaving `as const` alone. That is the whole ban, so a plugin pattern would only repeat it.

**What replaces an assertion.** Production code narrows instead: `instanceof` for DOM targets, `in` and `typeof` for unknown input, and a guard for a string that should be a union or a record key (`isGridField`, `sortColumn`). A guard's `value is T` is still a claim the compiler takes on trust, but it sits beside the runtime check that justifies it. Tests build partial fakes with `fromPartial` from `@total-typescript/shoehorn`, and narrow a nullable query result with Vitest's `assert`.

## Consequences

- **The rule's group may move.** A Biome release can promote or rename a nursery rule. When an upgrade reports an unknown rule in `biome.jsonc`, find where `noUnsafeTypeAssertion` went and plant an `as` to check it still fails.
- **A new package whose tests fake a client** adds `@total-typescript/shoehorn` to its own `devDependencies`, so Knip sees it.
