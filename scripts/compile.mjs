// Compile a character from Notion into its Sheet Data page.
// Usage: node scripts/compile.mjs <slug> [--out file.json]   (--out writes the file only; Notion is not changed)
import { readFileSync, writeFileSync } from "node:fs";
import { makeClient } from "../src/notion/client.mjs";
import { readJson, writeJson, PageTooLargeError } from "../src/notion/pages.mjs";
import { plainValue, keysOf } from "../src/import/rows.mjs";
import { compile } from "../src/compile/compile.mjs";
import { setNotionId } from "../src/character-config.mjs";

const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith("--"));
const outIdx = args.indexOf("--out");
const out = outIdx >= 0 ? args[outIdx + 1] : null;
const configPath = `characters/${slug}.json`;
const character = JSON.parse(readFileSync(configPath, "utf8"));
const ids = JSON.parse(readFileSync("notion-ids.json", "utf8"));
const notion = makeClient();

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
async function ensurePage(parent, title, emoji) {
  return (await childPage(parent, title)) || (await notion.pages.create({
    parent: { page_id: parent }, icon: { type: "emoji", emoji }, properties: { title: { title: [{ type: "text", text: { content: title } }] } },
  })).id;
}

const charId = character.notion.character;
const buildId = character.notion.characterBuild || (await childPage(charId, "Character Build"));
if (!buildId) throw new Error(`${slug}: no Character Build page. Run the importer first.`);
const build = await readJson(notion, buildId);
const wanted = new Set([...build.ddb.spells, ...build.ddb.items, ...build.ddb.feats, ...build.ddb.features, ...(build.ddb.lockedFeatures || []), ...build.ddb.classes].map((x) => x.key));

const rows = {};
for (const [db, ds] of Object.entries(ids.dataSources)) {
  let cursor;
  do {
    const r = await notion.dataSources.query({ data_source_id: ds, start_cursor: cursor });
    for (const p of r.results) {
      const hits = keysOf(p).filter((k) => wanted.has(k)); // a row answers to its DDB Key and its aliases
      if (!hits.length) continue;
      const row = {
        db, name: plainValue(p.properties.Name), legacy: plainValue(p.properties.Legacy) === true,
        defaultTiming: plainValue(p.properties["Default Timing"]),
        defaultIntent: (p.properties["Default Intent"].multi_select || []).map((o) => o.name),
        sheetDefaults: await readJson(notion, p.id, { heading: "Sheet defaults" }),
        raw: await readJson(notion, p.id, { heading: "DDB definition" }),
      };
      for (const key of hits) rows[key] = { ...row, ddbKey: key };
    }
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
}

const sheet = compile({ build, rows, character, now: new Date() });
const size = JSON.stringify(sheet, null, 1).length;
if (out) {
  writeFileSync(out, JSON.stringify(sheet, null, 1) + "\n");
  console.log(`Wrote ${out} (${(size / 1024).toFixed(1)} KB, ${sheet.entries.length} entries, ${sheet.warnings.length} warnings).`);
} else {
  const dataPage = character.notion.sheetData || (await ensurePage(charId, "Sheet Data", "🧮"));
  // A new character's config learns its Sheet Data page here (the sheet build reads notion.sheetData).
  if (setNotionId(configPath, "sheetData", dataPage)) console.log(`Set notion.sheetData in ${configPath}.`);
  const intro = "Compiled by scripts/compile.mjs for the character sheet. Don't edit: recompile instead.";
  try {
    await writeJson(notion, dataPage, sheet, { intro });
    console.log(`Sheet Data written to ${dataPage} (${(size / 1024).toFixed(1)} KB).`);
  } catch (e) {
    if (!(e instanceof PageTooLargeError)) throw e;
    const rulesPage = await ensurePage(charId, "Sheet Rules", "📖");
    const entries = Object.fromEntries(sheet.entries.map((x) => [x.key, x.rules]));
    await writeJson(notion, rulesPage, { schema: "sheet-rules/1", entries }, { intro });
    for (const x of sheet.entries) x.rules = { meta: x.rules.meta, text: "" };
    sheet.rulesPage = rulesPage;
    await writeJson(notion, dataPage, sheet, { intro });
    console.log(`Sheet Data written to ${dataPage}; rules text split to ${rulesPage}.`);
  }
  for (const w of sheet.warnings) console.log(`warning ${w.code}: ${w.message}`);
}
