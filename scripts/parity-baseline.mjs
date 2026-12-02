// Compiles Sheet Data offline for the four sheets, for the dnd-core parity check. Writes files only; no Notion.
//   Bob, Toki:    compiledFixtures() from scripts/make-fixtures.mjs (export + prototype migration + compile)
//   Bjorn, Dyp:   rows built from their export's own definitions, no custom data
// Usage: node scripts/parity-baseline.mjs <outDir>       -> <outDir>/<slug>.json
// The live baseline (Sheet Data as compiled from Notion) is separate:
//   node scripts/compile.mjs <slug> --out <dir>/<slug>.json
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { compile } from "../src/compile/compile.mjs";
import { compiledFixtures } from "./make-fixtures.mjs";
import { rowsFrom } from "../test/unit/rows-fixture.mjs";
// After the dnd-core switch the parser comes from the package; before it, from src/ddb.
const { parseExport } = await import("dnd-core").catch(() => import("../src/ddb/parse-export.mjs"));

const outDir = process.argv[2];
if (!outDir) throw new Error("usage: node scripts/parity-baseline.mjs <outDir>");
mkdirSync(outDir, { recursive: true });
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const now = new Date("2026-11-08T12:00:00Z");
const write = (slug, sd) => { writeFileSync(join(outDir, slug + ".json"), JSON.stringify(sd, null, 1) + "\n"); console.log(`${slug}: ${sd.entries.length} entries, ${sd.warnings.length} warnings`); };

for (const [slug, sd] of Object.entries(compiledFixtures())) write(slug, sd);

for (const [slug, file] of Object.entries({ bjorn: "bjorn-2026-11-08", dyp: "dyp-2026-11-08" })) {
  const { definitions, ddb } = parseExport(json(`tests/fixtures/ddb/${file}.json`));
  const build = { schema: "character-build/1", ddb, custom: { overrides: {}, extraEntries: [], fixes: [], modules: {}, notes: {} } };
  write(slug, compile({ build, rows: rowsFrom(definitions), character: json(`characters/${slug}.json`), now }));
}
