// Regenerates tests/fixtures/<slug>/sheet-data.json for the Playwright tests.
// Real path for both, offline: DDB export + prototype migration (both characters together, as live) + compile.
// The live equivalent is node scripts/compile.mjs <slug> --out tests/fixtures/<slug>/sheet-data.json.
import { readFileSync, writeFileSync } from "node:fs";
import { parseExport } from "../src/ddb/parse-export.mjs";
import { planMigration, buildIndex, mergeDefaults } from "../src/import/migrate.mjs";
import { compile } from "../src/compile/compile.mjs";
import { rowsFrom } from "../test/unit/rows-fixture.mjs";

const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const now = new Date("2026-11-08T12:00:00Z");
const out = (slug, sd) => { writeFileSync(`tests/fixtures/${slug}/sheet-data.json`, JSON.stringify(sd, null, 1) + "\n"); console.log(slug, sd.entries.length, "entries"); };
const EXPORTS = { toki: "tests/fixtures/ddb/toki-2026-11-08.json", bob: "tests/fixtures/ddb/bob-2026-11-08.json" };

// Both characters, migrated together so shared rows get one set of defaults (as scripts/migrate-prototype.mjs does).
export function compiledFixtures() {
  const slugs = Object.keys(EXPORTS);
  const parsed = Object.fromEntries(slugs.map((s) => [s, parseExport(json(EXPORTS[s]))]));
  const plans = slugs.map((s) => {
    const defs = parsed[s].definitions;
    const pairs = (db) => defs[db].map((d) => [d.name, d.ddbKey]);
    const extras = s === "toki" ? json("tests/fixtures/toki/extras.json") : null;
    return { slug: s, plan: planMigration(json(`tests/fixtures/${s}/build.json`), buildIndex({ spells: pairs("spells"), features: pairs("features"), feats: pairs("feats"), items: pairs("items") }), { ddb: parsed[s].ddb, extras }) };
  });
  const merged = mergeDefaults(plans);
  const out = {};
  for (const { slug, plan } of plans) {
    const allDefs = Object.fromEntries(Object.keys(parsed[slug].definitions).map((db) => [db, slugs.flatMap((s) => parsed[s].definitions[db])]));
    const custom = { overrides: merged.overrides[slug], extraEntries: plan.extraEntries, fixes: plan.fixes, modules: plan.modules, notes: {} };
    out[slug] = compile({ build: { schema: "character-build/1", ddb: parsed[slug].ddb, custom }, rows: rowsFrom(allDefs, merged.defaults), character: json(`characters/${slug}.json`), now });
  }
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("make-fixtures.mjs")) {
  for (const [slug, sd] of Object.entries(compiledFixtures())) out(slug, sd);
}
