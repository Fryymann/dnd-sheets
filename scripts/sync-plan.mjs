// Dry run of a DDB sync: what the export would change, as a sync-plan/1 object. Reads Notion; never writes to it.
// Usage: node scripts/sync-plan.mjs <export.json> [--out plan.json] [--decisions decisions.json]
// With --decisions, questions the file answers are left out of the plan (a re-plan after Ian's answers).
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { makeClient } from "../src/notion/client.mjs";
import { loadPlan } from "../src/sync/load.mjs";
import { formatPlan } from "../src/sync/plan.mjs";

const args = process.argv.slice(2);
const valueOf = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
const out = valueOf("--out");
const decisionsFile = valueOf("--decisions");
const flagValues = new Set([out, decisionsFile].filter(Boolean));
const file = args.find((a) => !a.startsWith("--") && !flagValues.has(a));
if (!file) {
  console.error("Usage: node scripts/sync-plan.mjs <export.json> [--out plan.json] [--decisions decisions.json]");
  process.exit(2);
}

const ids = JSON.parse(readFileSync("notion-ids.json", "utf8"));
const envelope = JSON.parse(readFileSync(file, "utf8"));
const decisions = decisionsFile ? JSON.parse(readFileSync(decisionsFile, "utf8")) : null;
// Read-only by construction: only the two read calls the loader uses are reachable.
const api = makeClient();
const notion = {
  dataSources: { query: (a) => api.dataSources.query(a) },
  blocks: { children: { list: (a) => api.blocks.children.list(a) } },
};
const bare = (id) => String(id || "").replace(/-/g, "").toLowerCase();
const findConfig = (identity) => {
  let found = null;
  for (const f of readdirSync("characters").filter((f) => f.endsWith(".json"))) {
    const c = JSON.parse(readFileSync(`characters/${f}`, "utf8"));
    if (c.notion && bare(c.notion.character) === bare(identity.pageId)) found = c;
  }
  return found;
};
const { plan, config, build } = await loadPlan(notion, { ids, envelope, decisions, findConfig });

console.log(formatPlan(plan));
console.log(`\nCharacter config: ${config ? `characters/${config.slug}.json` : "none (new character)"}; Character Build: ${build ? "found" : "none"}`);
if (out) {
  writeFileSync(out, JSON.stringify(plan, null, 1) + "\n");
  console.log(`\nWrote ${out}.`);
}
