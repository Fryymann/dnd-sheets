// Loads everything a sync plan needs from Notion (reads only) and builds the plan. Shared by scripts/sync-plan.mjs
// and scripts/sync-apply.mjs so the two cannot disagree about what a plan is.
import { plainValue } from "../import/rows.mjs";
import { parseExport } from "../ddb/parse-export.mjs";
import { readJson } from "../notion/pages.mjs";
import { identifyCharacter } from "./identify.mjs";
import { buildPlan, rowsFromPages, PLAN_DBS } from "./plan.mjs";

async function queryAll(notion, dataSourceId) {
  const all = [];
  let cursor;
  do {
    const r = await notion.dataSources.query({ data_source_id: dataSourceId, start_cursor: cursor, page_size: 100 });
    all.push(...r.results);
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return all;
}

async function childPage(notion, parent, title) {
  let cursor;
  do {
    const r = await notion.blocks.children.list({ block_id: parent, start_cursor: cursor });
    const b = r.results.find((x) => x.type === "child_page" && x.child_page.title === title);
    if (b) return b.id;
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return null;
}

/** Every game-data row of the planner's databases, as buildPlan reads them. */
export async function loadRows(notion, ids) {
  const pagesByDb = {};
  for (const db of PLAN_DBS) pagesByDb[db] = await queryAll(notion, ids.dataSources[db]);
  return rowsFromPages(pagesByDb);
}

/**
 * notion needs only dataSources.query and blocks.children.list. findConfig(identity) returns the character's config
 * (or null). decisions is a sync-decisions/1 object or null; answered questions are then left out of the plan.
 */
export async function loadPlan(notion, { ids, envelope, decisions = null, findConfig = () => null }) {
  const parsed = parseExport(envelope);
  const characterRows = (await queryAll(notion, ids.characters)).map((p) => ({
    pageId: p.id, name: plainValue(p.properties.Name) || "", ddbUrl: (p.properties["DnD Beyond"] && p.properties["DnD Beyond"].url) || null,
  }));
  const identity = identifyCharacter(envelope, characterRows);
  const config = identity.pageId ? findConfig(identity) : null;

  let build = null, plays = null;
  if (identity.pageId) {
    const buildId = (config && config.notion.characterBuild) || (await childPage(notion, identity.pageId, "Character Build"));
    if (buildId) build = await readJson(notion, buildId);
    if (config && config.notion.plays) plays = await readJson(notion, config.notion.plays);
  }

  const rowsByDb = await loadRows(notion, ids);
  const make = () => buildPlan({ envelope, parsed, build, rowsByDb, identity, decisions, plays });
  let plan = make();
  // For the few rows whose definition changed, read the stored definition so the plan can say which fields differ.
  if (plan.rows.changed.length) {
    const byPage = new Map(PLAN_DBS.flatMap((db) => rowsByDb[db].map((r) => [r.pageId, r])));
    for (const c of plan.rows.changed) {
      const r = byPage.get(c.pageId);
      try { r.raw = await readJson(notion, c.pageId, { heading: "DDB definition" }); } catch { /* left as properties only */ }
    }
    plan = make();
  }
  return { plan, parsed, identity, config, build, plays, rowsByDb };
}
