---
status: accepted
---

# Type assertions are banned

Code outside generated files carries no `as` assertion apart from `as const`, and no non-null `!` (#148). Biome enforces both: `nursery/noUnsafeTypeAssertion` and `style/noNonNullAssertion` are errors in `biome.jsonc`.

**Why a built-in rule, not a GritQL plugin.** Biome 2.5.14 ships `noUnsafeTypeAssertion`. A planted file showed it flags every assertion, widening ones like `"a" as string` included, and both halves of `as unknown as X`, while leaving `as const` alone. That is the whole ban, so a plugin pattern would only repeat it.

**Why a type guard is allowed when it is also unchecked.** A guard's `value is T` is a claim the compiler takes on trust, just as it takes an `as`. The difference is that the claim sits beside the runtime check that justifies it, so a reader can see whether it holds. An assertion carries no check at all.

## Consequences

- **The rule's group may move.** A Biome release can promote or rename a nursery rule, so an upgrade can report `noUnsafeTypeAssertion` as unknown in `biome.jsonc` and drop the ban until it is renamed there.
