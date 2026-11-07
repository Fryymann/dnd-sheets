// Merge a friend's "Export my changes" file into Notion, then recompile.
// Usage: node scripts/merge-edits.mjs <slug> <changes.json> [--dry-run]
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { makeClient } from "../src/notion/client.mjs";
import { readJson, writeJson } from "../src/notion/pages.mjs";
import { planMerge } from "../src/import/merge-edits.mjs";

const [slug, file] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const dry = process.argv.includes("--dry-run");
const character = JSON.parse(readFileSync(`characters/${slug}.json`, "utf8"));
const n = character.notion;
if (!n.sheetData) throw new Error(`${slug}: no notion.sheetData; compile first.`);
const notion = makeClient();

async function childPage(parent, title) {
  const r = await notion.blocks.children.list({ block_id: parent });
  const b = r.results.find((x) => x.type === "child_page" && x.child_page.title === title);
  return b ? b.id : null;
}
const buildId = n.characterBuild || (await childPage(n.character, "Character Build"));
const build = await readJson(notion, buildId);
const plays = await readJson(notion, n.plays);
const keys = new Set((await readJson(notion, n.sheetData)).entries.map((e) => e.key));
const edits = JSON.parse(readFileSync(file, "utf8"));
const r = planMerge(edits, build, plays, keys, slug);

console.log(`Applied ${r.applied.length}: ${r.applied.join(", ") || "none"}`);
for (const s of r.skipped) console.log(`Skipped ${s.key} (${s.reason})`);
for (const d of r.playDecisions) console.log(`Play "${d.name}": ${d.decision}${d.note ? " — " + d.note : ""}`);
for (const x of r.playIssues) console.log(`Play "${x.play}" uses ${x.key}, which isn't on the sheet`);
console.log(`Plays after merge: ${r.plays.plays.length}`);
if (!dry) {
  await writeJson(notion, buildId, { ...build, custom: { ...build.custom, overrides: r.overrides } });
  await writeJson(notion, n.plays, r.plays);
  const c = spawnSync(process.execPath, ["scripts/compile.mjs", slug], { stdio: "inherit" });
  process.exitCode = c.status;
}
