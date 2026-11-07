// Builds a friend's self-contained sheet: Sheet Data and Saved Plays are read from Notion now and embedded.
// Usage: node scripts/build-standalone.mjs <slug>   -> dist/<slug>-standalone.html
// Publish it as an artifact with capabilities {downloads: true} (for Export my changes) and share the link.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { makeClient } from "../src/notion/client.mjs";
import { readJson } from "../src/notion/pages.mjs";
import { buildPage } from "./build.mjs";

const slug = process.argv[2];
const character = JSON.parse(readFileSync(`characters/${slug}.json`, "utf8"));
const n = character.notion || {};
if (!n.sheetData) throw new Error(`${slug}: no notion.sheetData. Compile first (node scripts/compile.mjs ${slug}).`);
const notion = makeClient();
const sheetData = await readJson(notion, n.sheetData);
if (sheetData.rulesPage) {
  const rr = await readJson(notion, sheetData.rulesPage);
  for (const e of sheetData.entries) if (rr.entries[e.key]) e.rules = rr.entries[e.key];
  delete sheetData.rulesPage;
}
const plays = n.plays ? await readJson(notion, n.plays) : { schema: "sheet-plays/1", plays: [] };
const html = buildPage({ ...character, mode: "standalone" }, { mode: "standalone", sheetData, plays: { ...plays, schema: "sheet-plays/1" } });
mkdirSync("dist", { recursive: true });
writeFileSync(`dist/${slug}-standalone.html`, html);
console.log(`built dist/${slug}-standalone.html (${(html.length / 1024).toFixed(1)} KB)`);
