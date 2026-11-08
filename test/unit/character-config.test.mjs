import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setNotionId } from "../../src/character-config.mjs";

const config = { slug: "dyp", name: "Dyp Schitt", title: "Dyp Schitt Sheet", mode: "live", modules: [], notion: { character: "char-dyp", state: "s", plays: "p" } };

test("setNotionId adds a missing notion id, keeping every other field and its order, as 2-space JSON", () => {
  const file = join(mkdtempSync(join(tmpdir(), "config-")), "dyp.json");
  writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
  assert.equal(setNotionId(file, "sheetData", "sheet-1"), true);
  const text = readFileSync(file, "utf8");
  assert.equal(text, JSON.stringify({ ...config, notion: { ...config.notion, sheetData: "sheet-1" } }, null, 2) + "\n");
  assert.deepEqual(Object.keys(JSON.parse(text)), Object.keys(config));
});

test("setNotionId leaves a config that already has the id untouched", () => {
  const file = join(mkdtempSync(join(tmpdir(), "config-")), "dyp.json");
  const original = JSON.stringify({ ...config, notion: { ...config.notion, sheetData: "kept" } }, null, 2) + "\n";
  writeFileSync(file, original);
  assert.equal(setNotionId(file, "sheetData", "other"), false);
  assert.equal(readFileSync(file, "utf8"), original);
});
