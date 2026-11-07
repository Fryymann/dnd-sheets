// One-off: move the prototype sheets' hand work into game-data defaults and Character Build custom.
// Usage: node scripts/migrate-prototype.mjs <slug> [<slug> ...] [--dry-run]
// Run after importing a fresh DDB export for each slug. Writes docs/imports/migration-review.md.
// Never overwrites: a row marked Reviewed or with a non-empty Sheet defaults block keeps its defaults,
// and a Character Build whose custom already has content is left alone.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { makeClient } from "../src/notion/client.mjs";
import { readJson, writeJson } from "../src/notion/pages.mjs";
import { plainValue } from "../src/import/rows.mjs";
import { planMigration, mergeDefaults, buildIndex } from "../src/import/migrate.mjs";

const dry = process.argv.includes("--dry-run");
const slugs = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const ids = JSON.parse(readFileSync("notion-ids.json", "utf8"));
const notion = makeClient();

async function queryAll(ds) {
  const out = [];
  let cursor;
  do {
    const r = await notion.dataSources.query({ data_source_id: ds, start_cursor: cursor });
    out.push(...r.results);
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return out;
}
async function childPage(parent, title) {
  const r = await notion.blocks.children.list({ block_id: parent });
  const b = r.results.find((x) => x.type === "child_page" && x.child_page.title === title);
  return b ? b.id : null;
}

// rows: db -> [{id, name, key, reviewed, timing, intent}]
const rows = {};
for (const db of ["spells", "features", "feats", "items"]) {
  rows[db] = (await queryAll(ids.dataSources[db])).map((p) => ({
    id: p.id, name: plainValue(p.properties.Name), key: plainValue(p.properties["DDB Key"]),
    reviewed: plainValue(p.properties.Reviewed) === true,
  }));
}
const plans = [];
for (const s of slugs) {
  const ch = JSON.parse(readFileSync(`characters/${s}.json`, "utf8"));
  const buildId = await childPage(ch.notion.character, "Character Build");
  if (!buildId) throw new Error(`${s}: no Character Build page. Import a DDB export first.`);
  const build = await readJson(notion, buildId);
  const mine = (db, refs) => rows[db].filter((r) => refs.has(r.key)).map((r) => [r.name, r.key]);
  const index = buildIndex({
    spells: mine("spells", new Set(build.ddb.spells.map((x) => x.key))),
    features: mine("features", new Set(build.ddb.features.map((x) => x.key))),
    feats: mine("feats", new Set(build.ddb.feats.map((x) => x.key))),
    items: mine("items", new Set(build.ddb.items.map((x) => x.key))),
  });
  const proto = await readJson(notion, ch.notion.buildId);
  const extras = ch.notion.extrasId ? await readJson(notion, ch.notion.extrasId) : null;
  plans.push({ slug: s, buildId, build, plan: planMigration(proto, index, { ddb: { ...build.ddb, slots: build.ddb.slots }, extras }) });
}
const merged = mergeDefaults(plans.map(({ slug, plan }) => ({ slug, plan })));

const review = ["# Prototype migration review", "", `Run ${new Date().toISOString()}${dry ? " (dry run)" : ""} for ${slugs.join(", ")}.`, "",
  "Tick **Reviewed** on each game-data row whose defaults look right, or tell Clyde what to change.", "", "## Row defaults", "",
  "| Row | Timing | Intent | Sheet defaults | Written |", "| --- | --- | --- | --- | --- |"];
const byKey = new Map(Object.values(rows).flat().map((r) => [r.key, r]));
for (const [key, d] of Object.entries(merged.defaults)) {
  const row = byKey.get(key);
  let written = "no (not found)";
  if (row) {
    const current = await readJson(notion, row.id, { heading: "Sheet defaults" }).catch(() => ({}));
    if (row.reviewed) written = "no (Reviewed)";
    else if (Object.keys(current).length) written = "no (already set)";
    else {
      written = dry ? "would write" : "yes";
      if (!dry) {
        await notion.pages.update({ page_id: row.id, properties: {
          "Default Timing": { select: d.timing ? { name: d.timing } : null },
          "Default Intent": { multi_select: (d.intent || []).map((name) => ({ name })) },
        } });
        await writeJson(notion, row.id, d.sheetDefaults || {}, { heading: "Sheet defaults" });
      }
    }
  }
  review.push(`| ${row ? row.name : key} | ${d.timing || ""} | ${(d.intent || []).join(", ")} | \`${JSON.stringify(d.sheetDefaults || {})}\` | ${written} |`);
}
for (const { slug, buildId, build, plan } of plans) {
  const overrides = merged.overrides[slug];
  review.push("", `## ${slug}`, "", `Overrides: ${Object.keys(overrides).length}. Extra entries: ${plan.extraEntries.length}. Fixes: ${plan.fixes.length}. Modules: ${Object.keys(plan.modules).join(", ") || "none"}.`, "");
  review.push("Unmatched (kept as extra entries; no DDB definition found): " + (plan.unmatched.join(", ") || "none"), "");
  review.push("Extra entries: " + plan.extraEntries.map((e) => `\`${e.key}\``).join(", "), "");
  review.push("Fixes:", "", ...plan.fixes.filter((f) => !/^Carried/.test(f.why)).map((f) => `- \`${f.path}\` = ${JSON.stringify(f.value)}: ${f.why}`), "");
  const c = build.custom || {};
  const hasContent = Object.keys(c.overrides || {}).length || (c.extraEntries || []).length || (c.fixes || []).length || Object.keys(c.modules || {}).length;
  if (hasContent) { review.push("**Character Build custom already has content; left unchanged.**"); continue; }
  if (!dry) await writeJson(notion, buildId, { ...build, custom: { overrides, extraEntries: plan.extraEntries, fixes: plan.fixes, modules: plan.modules, notes: c.notes || {} } });
}
mkdirSync("docs/imports", { recursive: true });
writeFileSync("docs/imports/migration-review.md", review.join("\n") + "\n");
console.log(review.slice(0, 12).join("\n") + `\n… ${Object.keys(merged.defaults).length} row defaults. Full review: docs/imports/migration-review.md`);
