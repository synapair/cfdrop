import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
// @ts-ignore Plain JavaScript without type declarations.
import { normalizePath } from "../scripts/svg-path.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));

test("the generated colors and icons match the web UI's design tokens", () => {
  // Fails with a hint to run `npm run native:design`.
  execFileSync(process.execPath, ["src/native/scripts/generate-design.mjs", "--check"], { cwd: root });
});

test("no Windows style is hidden by a color with the same resource key", () => {
  const xaml = readFileSync(`${root}src/native/windows/Styles.xaml`, "utf8");
  const generated = readFileSync(`${root}src/native/windows/Generated/Design.g.cs`, "utf8");
  const colors = new Set([...generated.matchAll(/\("(\w+)", 0x/g)].map((match) => match[1]));
  const keys = [...xaml.matchAll(/x:Key="(\w+)"/g)].map((match) => match[1]);
  assert.ok(colors.size > 20 && keys.length > 10, `found ${colors.size} colors and ${keys.length} keys`);
  assert.deepEqual(keys.filter((key) => colors.has(key)), []);
  // Ui.StyleOf adds the ending, and every reference inside the file needs an existing key.
  for (const [style] of xaml.matchAll(/<Style x:Key="\w+"/g)) assert.match(style, /Style"$/);
  for (const [, key] of xaml.matchAll(/\{StaticResource (\w+)\}/g)) assert.ok(keys.includes(key), key);
});

test("the native clients know every method they call", () => {
  const protocol = readFileSync(`${root}src/native/host/protocol.ts`, "utf8");
  const clients = {
    "macos/Sources/CFDrop/AppModel.swift": /host\.call\(\s*"(\w+)"/g,
    "linux/cfdrop_app/model.py": /host\.call\(\s*"(\w+)"/g,
    "windows/AppModel.cs": /Host\.Call(?:Optional)?(?:<[^(]+>)?\(\s*"(\w+)"/g,
  };
  for (const [file, pattern] of Object.entries(clients)) {
    const methods = new Set(
      [...readFileSync(`${root}src/native/${file}`, "utf8").matchAll(pattern)].map((match) => match[1]),
    );
    assert.ok(methods.size > 15, `${file}: found only ${methods.size} calls`);
    for (const method of methods) assert.match(protocol, new RegExp(`^  ${method}\\(`, "m"), `${file}: ${method}`);
  }
});

test("icon paths become absolute lines and curves", () => {
  assert.equal(normalizePath("m1 2h3v-1z"), "M 1 2 L 4 2 L 4 1 Z");
  assert.match(normalizePath("M0 0a1 1 0 0 1 2 0"), /^M 0 0( C( -?[\d.]+){6}){2}$/);
});
