// One-time migration: rewrite each game-data row's `DDB Hash` with the stable hash (hashOf ignores per-character
// fields), computed from the row's own stored `## DDB definition` block. Writes only `DDB Hash`.
// Usage: node scripts/rehash-rows.mjs [--dry-run]
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { readJson } from "../src/notion/pages.mjs";
import { hashOf, plainValue } from "../src/import/rows.mjs";

async function queryAll(notion, dataSourceId) {
  const out = [];
  let cursor;
  do {
    const r = await notion.dataSources.query({ data_source_id: dataSourceId, start_cursor: cursor, page_size: 100 });
    out.push(...r.results);
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return out;
}

export async function rehashRows(notion, { ids, dryRun = false }) {
  const result = { checked: 0, rewritten: 0, skipped: [], byDb: {}, dryRun };
  for (const [db, dsId] of Object.entries(ids.dataSources)) {
    const stats = (result.byDb[db] = { checked: 0, rewritten: 0, skipped: 0 });
    for (const page of await queryAll(notion, dsId)) {
      result.checked++; stats.checked++;
      const name = plainValue(page.properties.Name) || "";
      let raw;
      try {
        raw = await readJson(notion, page.id, { heading: "DDB definition" });
      } catch (e) {
        result.skipped.push({ pageId: page.id, name, reason: e.message });
        stats.skipped++;
        continue;
      }
      const hash = hashOf(raw);
      if (plainValue(page.properties["DDB Hash"]) === hash) continue;
      if (!dryRun) {
        await notion.pages.update({ page_id: page.id, properties: { "DDB Hash": { rich_text: [{ type: "text", text: { content: hash } }] } } });
      }
      result.rewritten++; stats.rewritten++;
    }
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { makeClient } = await import("../src/notion/client.mjs");
  const dryRun = process.argv.includes("--dry-run");
  const ids = JSON.parse(readFileSync("notion-ids.json", "utf8"));
  const r = await rehashRows(makeClient(), { ids, dryRun });
  console.log(`${dryRun ? "DRY RUN (nothing written)" : "Rehashed"}: checked ${r.checked}, rewritten ${r.rewritten}, skipped ${r.skipped.length}`);
  for (const [db, s] of Object.entries(r.byDb)) console.log(`  ${db}: checked ${s.checked}, rewritten ${s.rewritten}, skipped ${s.skipped}`);
  for (const s of r.skipped) console.log(`  skipped ${s.pageId} "${s.name}": ${s.reason}`);
}
