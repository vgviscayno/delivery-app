import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import {
  devBuildState,
  readBuildRecord,
  recordBuild,
  updateTimeIn,
} from "./lib/dev-build.mjs";
import { surfaces } from "./lib/local-dev.mjs";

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

describe("the build record", () => {
  test("is read back as it was written, and null when missing or cut short", (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), "dev-build-"));
    t.after(() => rmSync(dir, { recursive: true }));
    assert.equal(readBuildRecord(dir), null);

    recordBuild(dir, built);
    assert.deepEqual(readBuildRecord(dir), built);

    writeFileSync(path.join(dir, ".expo", "native-build.json"), '{"fingerpr');
    assert.equal(readBuildRecord(dir), null);
  });
});

for (const app of ["customer", "driver"]) {
  test(`${app} is looked up under the package its app config installs`, () => {
    const config = readFileSync(path.join(surfaces[app].dir, "app.config.ts"), "utf8");
    assert.equal(config.match(/package: "(.+)"/)[1], surfaces[app].androidPackage);
  });
}
