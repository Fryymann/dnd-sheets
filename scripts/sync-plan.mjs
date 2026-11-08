// Dry run of a DDB sync: what the export would change, as a sync-plan/1 object. Reads Notion; never writes to it.
// Usage: node scripts/sync-plan.mjs <export.json> [--out plan.json]
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { makeClient } from "../src/notion/client.mjs";
import { readJson } from "../src/notion/pages.mjs";
import { plainValue } from "../src/import/rows.mjs";
import { parseExport } from "../src/ddb/parse-export.mjs";
import { identifyCharacter } from "../src/sync/identify.mjs";
import { buildPlan, rowsFromPages, formatPlan, PLAN_DBS } from "../src/sync/plan.mjs";

const args = process.argv.slice(2);
const outIdx = args.indexOf("--out");
const out = outIdx >= 0 ? args[outIdx + 1] : null;
const file = args.find((a, i) => !a.startsWith("--") && (outIdx < 0 || i !== outIdx + 1));
if (!file) {
  console.error("Usage: node scripts/sync-plan.mjs <export.json> [--out plan.json]");
  process.exit(2);
}

const ids = JSON.parse(readFileSync("notion-ids.json", "utf8"));
const envelope = JSON.parse(readFileSync(file, "utf8"));
const parsed = parseExport(envelope);
// Read-only by construction: only the two read calls this script uses are reachable.
const api = makeClient();
const notion = {
  dataSources: { query: (a) => api.dataSources.query(a) },
  blocks: { children: { list: (a) => api.blocks.children.list(a) } },
};
const bare = (id) => String(id || "").replace(/-/g, "").toLowerCase();

async function queryAll(dataSourceId) {
  const all = [];
  let cursor;
  do {
    const r = await notion.dataSources.query({ data_source_id: dataSourceId, start_cursor: cursor, page_size: 100 });
    all.push(...r.results);
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return all;
}
async function childPage(parent, title) {
  let cursor;
  do {
    const r = await notion.blocks.children.list({ block_id: parent, start_cursor: cursor });
    const b = r.results.find((x) => x.type === "child_page" && x.child_page.title === title);
    if (b) return b.id;
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return null;
}

// ---- who is this ----
const characterRows = (await queryAll(ids.characters)).map((p) => ({
  pageId: p.id, name: plainValue(p.properties.Name) || "", ddbUrl: (p.properties["DnD Beyond"] && p.properties["DnD Beyond"].url) || null,
}));
const identity = identifyCharacter(envelope, characterRows);

// ---- their Build (none for a new character) ----
let config = null;
if (identity.pageId) {
  for (const f of readdirSync("characters").filter((f) => f.endsWith(".json"))) {
    const c = JSON.parse(readFileSync(`characters/${f}`, "utf8"));
    if (c.notion && bare(c.notion.character) === bare(identity.pageId)) config = c;
  }
}
let build = null, plays = null;
if (identity.pageId) {
  const buildId = (config && config.notion.characterBuild) || (await childPage(identity.pageId, "Character Build"));
  if (buildId) build = await readJson(notion, buildId);
  if (config && config.notion.plays) plays = await readJson(notion, config.notion.plays);
}

// ---- game-data rows (properties only) ----
const pagesByDb = {};
for (const db of PLAN_DBS) pagesByDb[db] = await queryAll(ids.dataSources[db]);
const rowsByDb = rowsFromPages(pagesByDb);

let plan = buildPlan({ envelope, parsed, build, rowsByDb, identity, decisions: null, plays });
// For the few rows whose definition changed, read the stored definition so the plan can say which fields differ.
if (plan.rows.changed.length) {
  const byPage = new Map(PLAN_DBS.flatMap((db) => rowsByDb[db].map((r) => [r.pageId, r])));
  for (const c of plan.rows.changed) {
    const r = byPage.get(c.pageId);
    try { r.raw = await readJson(notion, c.pageId, { heading: "DDB definition" }); } catch { /* left as properties only */ }
  }
  plan = buildPlan({ envelope, parsed, build, rowsByDb, identity, decisions: null, plays });
}

console.log(formatPlan(plan));
console.log(`\nCharacter config: ${config ? `characters/${config.slug}.json` : "none (new character)"}; Character Build: ${build ? "found" : "none"}`);
if (out) {
  writeFileSync(out, JSON.stringify(plan, null, 1) + "\n");
  console.log(`\nWrote ${out}.`);
}
