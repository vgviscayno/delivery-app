---
status: accepted
---

# Mobile component tests run in Vitest, on real React Native

The mobile apps test their components with Vitest and React Native Testing Library (RNTL), the same runner as every other package in the workspace. `react-native` is loaded by the `vitest-native` plugin with its `native` engine: React Native's own JavaScript runs, with its Flow stripped by `@react-native/babel-preset`, and only the native boundary (TurboModules and native host components) is mocked. The settings both apps share live in `@courier/mobile-test`, whose `mobileTestConfig()` an app's `vitest.config.mts` exports as is. Both apps are wired up, so the driver's pure `*.test.ts` modules run on the same engine as the customer's; the driver adds RNTL and `test-renderer` to its dev dependencies when its first component test lands. It pins the engine to `native` and the platform to `android`, the only platform the apps ship on (ADR 0019).

**Why Vitest: one runner across the workspace.** Every other package already runs `vitest run` under `turbo run test`. A second runner would mean a second config dialect, a second mocking API and a second set of matchers, for two apps out of seven packages.

**Why real React Native, not a stand-in.** What a component test checks is what the screen does on a device. RN 0.88's `Text` is not an accessibility element on Android unless it is pressable or says `accessible`, so TalkBack does not focus it alone. The address book's failure notice had the `alert` role and was still not focusable on Android, and the first component test found it. A stand-in for `Text` would have passed that test.

## Considered options

**Jest with `jest-expo` or `@react-native/jest-preset`.** This is what RNTL is built and tested against, and it would work without any plugin. Rejected for the second runner, above. That preset also swaps `View`, `Text`, `TextInput` and `Image` for stand-ins, which is the weakness of the next option too.

**A hand-written `react-native` shim** aliased in Vite, giving RNTL host components named `View` and `Text` and a `Pressable` that copied RN's responder contract. It ran on Vitest 3 with no upgrade. Rejected because we would own its fidelity: every RN release could change a host name, a prop default or the responder contract, and nothing would tell us. The Android `Text` default above is exactly what a shim gets wrong.

**`react-native-web` with `@testing-library/react`**, as the console tests its components. Rejected because it tests the web implementation of each component, with web semantics (`aria-*`, DOM roles), not what the app runs.

## Consequences

- **The workspace moved to Vitest 5 and Vite 8, and needs Node 22.22.3 or later.** `vitest-native` needs all three, and Node's in-thread module hooks are what it loads React Native through.
- **A React Native upgrade waits for `vitest-native`.** Each release names the React Native and Expo versions it supports (0.15.1: React Native 0.86 to 0.88, Expo SDK 57 and 58). Bump `react-native`, `@react-native/babel-preset` (matched to the same minor) and `vitest-native` together. If `vitest-native` has no release for the new React Native yet, the component tests are what break: a module React Native added or moved fails to load, or a native module nothing mocks throws on first use. `../../packages/mobile-test/node_modules/.bin/vitest-native doctor`, run from the app's directory, reports a version mismatch. Its warning that `vitest.config.mts` does not import `vitest-native` is expected, because the import is in `@courier/mobile-test`. Pure `*.test.ts` modules run in the same `vitest run` and break with them.
- **RNTL's fake timers rely on Jest's globals.** `vitest-native` provides a `jest` compatibility layer, so `jest.useFakeTimers` works, but no component test uses fake timers yet. Reach for Vitest's own `vi.useFakeTimers` first, and check that `waitFor` still advances.
- **`vitest-native` is beta.** If it stalls a full quarter behind a React Native release the apps need, the fallback is Jest with `jest-expo`, for the mobile apps only. The tests are written against RNTL, so they move as they are.
- **Rendered host names are React Native's own** (`RCTView`, `RCTText`), not `View` and `Text`. Tests find elements by text, role and label, never by host name.
- **Native libraries need a preset or a mock.** `vitest-native` detects presets for libraries such as `react-native-safe-area-context`. A screen that renders `@rnmapbox/maps` or Transistorsoft needs a mock of that module before it can be tested.
