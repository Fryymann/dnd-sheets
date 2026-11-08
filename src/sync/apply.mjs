// The guided sync: plan (with Ian's answers) -> import -> record the answers. Pure of the file system except through
// the notion client it is given; scripts/sync-apply.mjs reads the files and writes the config and the report.
import { importCharacter } from "../import/import.mjs";
import { loadPlan, loadRows } from "./load.mjs";
import { PLAN_DBS } from "./plan.mjs";
import { loadDecisions, recordDecisions, linkHashes, priorHashes, validateDecisions, describeDecisions } from "./record.mjs";

const bare = (id) => String(id || "").replace(/-/g, "").toLowerCase();

export function rowPageIdsOf(rowsByDb, link = {}) {
  const out = {};
  for (const rows of Object.values(rowsByDb)) for (const r of rows) for (const k of r.keys || []) out[k] = r.pageId;
  for (const [k, id] of Object.entries(link)) out[k] = id;
  return out;
}

/** Refuses, before any write, when Notion lacks the properties the sync writes (scripts/setup-notion.mjs adds them). */
export async function checkSchema(notion, ids) {
  const want = [
    ...PLAN_DBS.map((db) => [db, ids.dataSources[db], ["DDB Aliases", "Sync Decisions", ...(db === "features" || db === "feats" ? ["Sheet Support"] : [])]]),
    ["characters", ids.characters, ["Locked Features"]],
  ];
  const missing = [];
  for (const [db, id, props] of want) {
    const ds = await notion.dataSources.retrieve({ data_source_id: id });
    const have = new Set(Object.keys(ds.properties || {}));
    const lack = props.filter((p) => !have.has(p));
    if (lack.length) missing.push(`${db}: ${lack.join(", ")}`);
  }
  if (missing.length) throw new Error(`Notion is missing properties the sync writes (${missing.join("; ")}). Run node scripts/setup-notion.mjs first. Nothing was changed.`);
}

export async function applySync(notion, { slug, config, envelope, ids, decisions = null, dryRun = false, now = new Date() }) {
  const dec = decisions ? loadDecisions(decisions, slug) : null;
  await checkSchema(notion, ids);
  const loaded = await loadPlan(notion, { ids, envelope, decisions: dec, findConfig: () => config });
  const { plan, identity, parsed, rowsByDb } = loaded;

  if (identity.match !== "id") {
    throw new Error(`This export is not matched to a Characters row by its D&D Beyond ID (${identity.match === "name" ? "only similar names found" : "no row found"}). `
      + "For a new character run scripts/new-character.mjs first; otherwise fix the row's DnD Beyond URL. Nothing was changed.");
  }
  if (bare(identity.pageId) !== bare(config.notion.character)) {
    throw new Error(`The export belongs to Characters row ${identity.pageId}, but characters/${slug}.json is for ${config.notion.character}. Nothing was changed.`);
  }

  validateDecisions(dec, { parsed, rowsByDb });
  const nearMatchKeys = plan.rows.nearMatch.map((n) => n.ddbKey);
  const report = await importCharacter(notion, { character: config, envelope, ids, dryRun, now, decisions: dec, nearMatchKeys });

  // Record only after the import succeeded, so a failed import leaves no half-recorded answers.
  const rows = dryRun ? rowsByDb : await loadRows(notion, ids);
  const hashes = { linkHashes: linkHashes({ parsed, rowsByDb, decisions: dec }), priorHashes: priorHashes({ rowsByDb, decisions: dec }) };
  const recorded = await recordDecisions(notion, {
    buildId: dryRun && /^dry-/.test(report.buildPageId || "") ? null : report.buildPageId,
    rowPageIds: rowPageIdsOf(rows, (dec && dec.link) || {}), decisions: dec, ...hashes, ddb: parsed.ddb, now, dryRun,
  });
  const decided = dec ? describeDecisions({ decisions: dec, parsed, rowsByDb, ...hashes }) : null;
  return { plan, report, recorded, decided, buildPageId: dryRun ? null : report.buildPageId, identity };
}
