// The guided import: applies Ian's answers (a sync-decisions/1 file), imports, then records the answers.
// Usage: node scripts/sync-apply.mjs <slug> <export.json> <decisions.json> [--dry-run]
// Writes to Notion (with --dry-run it only reads). Order: plan -> import -> record -> report.
// A re-run on the same day appends to that day's report instead of replacing it.
import { readFileSync } from "node:fs";
import { makeClient } from "../src/notion/client.mjs";
import { applySync } from "../src/sync/apply.mjs";
import { formatPlan } from "../src/sync/plan.mjs";
import { formatImportReport, writeImportReport } from "../src/import/report.mjs";
import { setNotionId } from "../src/character-config.mjs";

const dryRun = process.argv.includes("--dry-run");
const [slug, file, decisionsFile] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!slug || !file || !decisionsFile) {
  console.error("Usage: node scripts/sync-apply.mjs <slug> <export.json> <decisions.json> [--dry-run]");
  process.exit(2);
}
const configPath = `characters/${slug}.json`;
const config = JSON.parse(readFileSync(configPath, "utf8"));
const ids = JSON.parse(readFileSync("notion-ids.json", "utf8"));
const envelope = JSON.parse(readFileSync(file, "utf8"));
const decisions = JSON.parse(readFileSync(decisionsFile, "utf8"));
const now = new Date();

let result;
try {
  result = await applySync(makeClient(), { slug, config, envelope, ids, decisions, dryRun, now });
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const { plan, report, recorded, decided, buildPageId } = result;

if (buildPageId && setNotionId(configPath, "characterBuild", buildPageId)) console.log(`Set notion.characterBuild in ${configPath}.`);
const text = formatImportReport({ slug, file, envelope, r: report, dryRun, now, planText: formatPlan(plan), plan, decisions, decided, recorded,
  characterName: config.name || plan.export.name });
console.log(text);
if (!dryRun) {
  const path = `docs/imports/${now.toISOString().slice(0, 10)}-${slug}.md`;
  console.log(writeImportReport(path, text, now) === "appended" ? `Appended a re-run to ${path}.` : `Wrote ${path}.`);
} else {
  console.log("Dry run: nothing was written to Notion, the config or docs/imports.");
}
