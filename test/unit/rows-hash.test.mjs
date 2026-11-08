import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hashOf, stableDefinition, VOLATILE_FIELDS } from "../../src/import/rows.mjs";
import { parseExport } from "../../src/ddb/parse-export.mjs";

const dir = new URL("../../tests/fixtures/ddb/", import.meta.url);
const load = (f) => parseExport(JSON.parse(readFileSync(new URL(f, dir), "utf8")));
const fixtures = {
  bjorn: "bjorn-2026-11-08.json", bob: "bob-2026-11-08.json", dyp: "dyp-2026-11-08.json",
  toki: "toki-2026-11-08.json", tythus: "tythus-2026-07-25.json",
};
const parsed = Object.fromEntries(Object.entries(fixtures).map(([c, f]) => [c, load(f)]));
const find = (c, db, key) => parsed[c].definitions[db].find((d) => d.ddbKey === key);

test("War Caster hashes the same from Bjorn and Dyp", () => {
  const key = "1088085227:1789209";
  const a = find("bjorn", "feats", key), b = find("dyp", "feats", key);
  assert.notDeepEqual(a.raw.prerequisites, b.raw.prerequisites);
  assert.equal(hashOf(a.raw), hashOf(b.raw));
});

test("a real change still changes the hash", () => {
  const a = find("bjorn", "feats", "1088085227:1789209");
  assert.notEqual(hashOf(a.raw), hashOf({ ...a.raw, description: `${a.raw.description} edited` }));
});

test("stableDefinition drops volatile fields and does not mutate", () => {
  const raw = { name: "x", prerequisites: [1] };
  const s = stableDefinition(raw);
  assert.ok(VOLATILE_FIELDS.includes("prerequisites"));
  assert.equal("prerequisites" in s, false);
  assert.equal(s.name, "x");
  assert.ok("prerequisites" in raw);
});

test("every key shared by two characters hashes the same", () => {
  const seen = new Map();
  let shared = 0;
  for (const [c, p] of Object.entries(parsed)) {
    for (const [db, defs] of Object.entries(p.definitions)) {
      for (const d of defs) {
        const k = `${db}|${d.ddbKey}`;
        const h = hashOf(d.raw);
        if (seen.has(k) && seen.get(k).c !== c) {
          shared++;
          assert.equal(h, seen.get(k).h, `${k} differs between ${seen.get(k).c} and ${c}`);
        } else if (!seen.has(k)) seen.set(k, { c, h });
      }
    }
  }
  assert.ok(shared > 0);
});
