import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { devBuildState, updateTimeIn } from "./lib/dev-build.mjs";

const built = { fingerprint: "a1", installedAt: "2026-12-23 02:27:23" };

describe("the installed dev build", () => {
  test("is current while the native side is what it was built from", () => {
    assert.equal(devBuildState(built, { ...built }), "current");
  });

  test("is stale once the native side has changed since", () => {
    assert.equal(devBuildState(built, { ...built, fingerprint: "b2" }), "stale");
  });

  test("is unrecorded when no build was ever recorded", () => {
    assert.equal(devBuildState(null, { ...built }), "unrecorded");
  });

  test("is unrecorded when something else installed the app since", () => {
    const now = { fingerprint: "b2", installedAt: "2026-12-24 09:00:00" };
    assert.equal(devBuildState(built, now), "unrecorded");
  });

  test("is unrecorded when the device doesn't have the app", () => {
    assert.equal(devBuildState(built, { ...built, installedAt: null }), "unrecorded");
    assert.equal(
      devBuildState(
        { ...built, installedAt: null },
        { fingerprint: "b2", installedAt: null },
      ),
      "unrecorded",
    );
  });
});

describe("the install time in `dumpsys package`", () => {
  test("is read from the app's own entry", () => {
    const dump = [
      "Packages:",
      "  Package [com.courierops.customer] (1a2b3c):",
      "    timeStamp=2026-12-23 02:27:20",
      "    lastUpdateTime=2026-12-23 02:27:23",
    ].join("\n");
    assert.equal(updateTimeIn(dump), "2026-12-23 02:27:23");
  });

  test("is null when the app isn't installed", () => {
    assert.equal(updateTimeIn("Unable to find package: com.courierops.customer\n"), null);
  });
});
