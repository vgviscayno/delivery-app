import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

export function devBuildState(recorded, current) {
  if (!recorded || !current.installedAt || recorded.installedAt !== current.installedAt) {
    return "unrecorded";
  }
  return recorded.fingerprint === current.fingerprint ? "current" : "stale";
}

export function updateTimeIn(dump) {
  return dump.match(/^\s*lastUpdateTime=(.+?)\s*$/m)?.[1] ?? null;
}

async function nativeFingerprint(appDir) {
  const fromApp = createRequire(path.join(appDir, "package.json"));
  const fromExpo = createRequire(fromApp.resolve("expo/package.json"));
  const { createFingerprintAsync, DEFAULT_SOURCE_SKIPS, SourceSkips } =
    fromExpo("@expo/fingerprint");
  const { hash } = await createFingerprintAsync(appDir, {
    platforms: ["android"],
    silent: true,
    sourceSkips:
      DEFAULT_SOURCE_SKIPS | SourceSkips.PackageJsonScriptsAll | SourceSkips.GitIgnore,
  });
  return hash;
}

function installedAt(adb, device, androidPackage) {
  const dump = spawnSync(
    adb,
    ["-s", device, "shell", "dumpsys", "package", androidPackage],
    { encoding: "utf8" },
  );
  return updateTimeIn(dump.stdout ?? "");
}

export async function currentBuild({ appDir, adb, device, androidPackage }) {
  return {
    fingerprint: await nativeFingerprint(appDir),
    installedAt: installedAt(adb, device, androidPackage),
  };
}

const recordPath = (appDir) => path.join(appDir, ".expo", "native-build.json");

export function readBuildRecord(appDir) {
  const file = recordPath(appDir);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

export function recordBuild(appDir, build) {
  mkdirSync(path.dirname(recordPath(appDir)), { recursive: true });
  writeFileSync(recordPath(appDir), `${JSON.stringify(build)}\n`);
}
