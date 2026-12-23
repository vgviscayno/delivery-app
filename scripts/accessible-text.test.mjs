import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RULE = /A Text with an accessibilityRole needs accessible/;

const project = mkdtempSync(path.join(tmpdir(), "accessible-text-"));
after(() => rmSync(project, { recursive: true }));
const { config } = ts.readConfigFile(path.join(repoRoot, "biome.jsonc"), ts.sys.readFile);
writeFileSync(
  path.join(project, "biome.jsonc"),
  JSON.stringify({
    plugins: (config.plugins ?? []).map((plugin) => path.resolve(repoRoot, plugin)),
  }),
);

function lint(jsx) {
  writeFileSync(
    path.join(project, "Fixture.tsx"),
    `import { Text, View } from "react-native";\nexport const fixture = [${jsx}, Text, View];\n`,
  );
  const result = spawnSync(
    path.join(repoRoot, "node_modules", ".bin", "biome"),
    ["lint", "."],
    { cwd: project, encoding: "utf8" },
  );
  return { refused: RULE.test(result.stdout + result.stderr), status: result.status };
}

describe("a Text with an accessibilityRole", () => {
  for (const [name, jsx] of [
    ["without accessible", `<Text accessibilityRole="alert">Hi</Text>`],
    ["nested in another Text", `<Text>a<Text accessibilityRole="link">b</Text></Text>`],
    ["that closes itself", `<Text accessibilityRole="alert" />`],
    [
      "whose label only mentions accessible",
      `<Text accessibilityLabel="accessible" accessibilityRole="alert">Hi</Text>`,
    ],
  ]) {
    test(`fails the lint ${name}`, () => {
      const { refused, status } = lint(jsx);
      assert.equal(refused, true);
      assert.notEqual(status, 0);
    });
  }

  test("passes with accessible", () => {
    assert.deepEqual(lint(`<Text accessible accessibilityRole="alert">Hi</Text>`), {
      refused: false,
      status: 0,
    });
  });
});

test("other elements and plain Text are left alone", () => {
  assert.deepEqual(lint(`<View accessibilityRole="tablist"><Text>Hi</Text></View>`), {
    refused: false,
    status: 0,
  });
});
