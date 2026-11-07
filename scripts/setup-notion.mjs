// Creates the Game Data databases and the new Characters / Items & Artifacts properties. Safe to re-run.
// Usage: node scripts/setup-notion.mjs [--dry-run]
import { writeFileSync } from "node:fs";
import { makeClient } from "../src/notion/client.mjs";
import { planSetup, toRequest, GAME_DATA_DBS, COMMON_PROPS, GAME_DATA_PAGE_TITLE } from "../src/notion/schema.mjs";

const DND_PAGE = "e169cacb8abe470b88906f1325cd63bb";
const CHARACTERS_DS = "2e4fe8ec-ae8f-805f-b4f6-000b1148ad99";
const ITEMS_ARTIFACTS_DS = "224c3b30-1f8a-4274-838e-d6830af836e6";
const dry = process.argv.includes("--dry-run");
const notion = makeClient();
const plain = (rt) => (rt || []).map((t) => t.plain_text).join("");

async function children(id) {
  const out = [];
  let cursor;
  do {
    const r = await notion.blocks.children.list({ block_id: id, start_cursor: cursor });
    out.push(...r.results);
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return out;
}
const propTypes = (ds) => Object.fromEntries(Object.entries(ds.properties).map(([n, p]) => [n, p.type]));

async function discover() {
  const page = (await children(DND_PAGE)).find((b) => b.type === "child_page" && b.child_page.title === GAME_DATA_PAGE_TITLE);
  const dbs = {};
  if (page) {
    for (const b of await children(page.id)) {
      if (b.type !== "child_database") continue;
      const def = GAME_DATA_DBS.find((d) => d.title === b.child_database.title);
      if (!def) continue;
      const db = await notion.databases.retrieve({ database_id: b.id });
      const dsId = db.data_sources[0].id;
      dbs[def.key] = { databaseId: b.id, dataSourceId: dsId, properties: propTypes(await notion.dataSources.retrieve({ data_source_id: dsId })) };
    }
  }
  return {
    gameDataPageId: page ? page.id : null,
    dbs,
    characters: { properties: propTypes(await notion.dataSources.retrieve({ data_source_id: CHARACTERS_DS })) },
    itemsArtifacts: { properties: propTypes(await notion.dataSources.retrieve({ data_source_id: ITEMS_ARTIFACTS_DS })) },
  };
}

const existing = await discover();
const actions = planSetup(existing);
const label = (a) => a.kind === "createPage" ? `create page "${GAME_DATA_PAGE_TITLE}"`
  : a.kind === "createDb" ? `create database ${GAME_DATA_DBS.find((d) => d.key === a.key).title}`
  : a.kind === "addProperty" ? `add ${a.def.type} "${a.name}" to ${a.target}${a.def.to ? " → " + a.def.to : ""}`
  : `CONFLICT: ${a.target}."${a.name}" is ${a.actual}, expected ${a.expected} (left alone)`;
if (!actions.length) console.log("Nothing to do.");
actions.forEach((a) => console.log((dry ? "[dry-run] " : "") + label(a)));

if (!dry && actions.length) {
  const ids = { characters: CHARACTERS_DS, itemsArtifacts: ITEMS_ARTIFACTS_DS };
  for (const [k, v] of Object.entries(existing.dbs)) ids[k] = v.dataSourceId;
  const dbIds = Object.fromEntries(Object.entries(existing.dbs).map(([k, v]) => [k, v.databaseId]));
  let pageId = existing.gameDataPageId;
  for (const a of actions) {
    if (a.kind === "createPage") {
      pageId = (await notion.pages.create({
        parent: { page_id: DND_PAGE }, icon: { type: "emoji", emoji: "📚" },
        properties: { title: { title: [{ text: { content: GAME_DATA_PAGE_TITLE } }] } },
        children: [{ type: "paragraph", paragraph: { rich_text: [{ type: "text", text: { content:
          "Rules data from D&D Beyond exports, used by the dnd-sheets character sheets. Rows are filled by the importer; the Sheet defaults block and the Reviewed checkbox on each row are hand-made and never touched by imports." } }] } }],
      })).id;
    } else if (a.kind === "createDb") {
      const def = GAME_DATA_DBS.find((d) => d.key === a.key);
      const props = {};
      for (const [n, p] of Object.entries({ ...COMMON_PROPS, ...def.properties })) if (p.type !== "relation") props[n] = toRequest(p, ids);
      const db = await notion.databases.create({
        parent: { type: "page_id", page_id: pageId }, icon: { type: "emoji", emoji: def.icon },
        title: [{ type: "text", text: { content: def.title } }], initial_data_source: { properties: props },
      });
      dbIds[a.key] = db.id;
      ids[a.key] = db.data_sources[0].id;
    } else if (a.kind === "addProperty") {
      await notion.dataSources.update({ data_source_id: ids[a.target], properties: { [a.name]: toRequest(a.def, ids) } });
    }
  }
  const out = { dndPage: DND_PAGE, gameDataPage: pageId, characters: CHARACTERS_DS, itemsArtifacts: ITEMS_ARTIFACTS_DS, databases: dbIds, dataSources: Object.fromEntries(GAME_DATA_DBS.map((d) => [d.key, ids[d.key]])) };
  writeFileSync("notion-ids.json", JSON.stringify(out, null, 2) + "\n");
  console.log("Done. Wrote notion-ids.json.");
}
if (actions.some((a) => a.kind === "conflict")) process.exitCode = 1;
