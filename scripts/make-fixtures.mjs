// Regenerates tests/fixtures/<slug>/sheet-data.json for the Playwright tests.
//   toki: real path — DDB export fixture + prototype migration + compile.
//   bob:  from his prototype Build Data (no DDB export yet); switch to the real path once imported.
import { readFileSync, writeFileSync } from "node:fs";
import { parseExport } from "../src/ddb/parse-export.mjs";
import { planMigration, buildIndex } from "../src/import/migrate.mjs";
import { compile } from "../src/compile/compile.mjs";
import { sheetDataFromPrototype } from "../src/compile/from-prototype.mjs";
import { rowsFrom } from "../test/unit/rows-fixture.mjs";

const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const now = new Date("2026-11-07T12:00:00Z");
const out = (slug, sd) => { writeFileSync(`tests/fixtures/${slug}/sheet-data.json`, JSON.stringify(sd, null, 1) + "\n"); console.log(slug, sd.entries.length, "entries"); };

export function tokiCompiled() {
  const parsed = parseExport(json("tests/fixtures/ddb/toki-2026-08-13.json"));
  const pairs = (db) => parsed.definitions[db].map((d) => [d.name, d.ddbKey]);
  const plan = planMigration(json("tests/fixtures/toki/build.json"), buildIndex({ spells: pairs("spells"), features: pairs("features"), feats: pairs("feats"), items: pairs("items") }),
    { ddb: parsed.ddb, extras: json("tests/fixtures/toki/extras.json") });
  const custom = { overrides: plan.overrides, extraEntries: plan.extraEntries, fixes: plan.fixes, modules: plan.modules, notes: {} };
  return compile({ build: { schema: "character-build/1", ddb: parsed.ddb, custom }, rows: rowsFrom(parsed.definitions, plan.defaults), character: json("characters/toki.json"), now });
}

if (process.argv[1] && process.argv[1].endsWith("make-fixtures.mjs")) {
  out("toki", tokiCompiled());
  out("bob", sheetDataFromPrototype(json("tests/fixtures/bob/build.json"), { character: json("characters/bob.json"), now }));
}
