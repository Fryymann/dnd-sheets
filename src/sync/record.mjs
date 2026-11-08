// Records Ian's answers so they are not asked twice. This is the only code that writes Character Build `custom`, and
// it only appends to custom.syncDecisions; every other field is written back as it was read. It writes only on answers.
import { readJson, writeJson, toRichTextChunks } from "../notion/pages.mjs";
import { hashOf, plainValue } from "../import/rows.mjs";

export const SHEET_SUPPORT = ["Unreviewed", "Nothing needed", "Resource", "Per-turn pool", "Module candidate", "Module built"];
const PLAN_DBS = ["classes", "species", "feats", "subclasses", "features", "backgrounds", "spells", "items"];
const bare = (id) => String(id).replace(/-/g, "").toLowerCase();

/** Checks a sync-decisions/1 object. slug may be null to skip the slug check. */
export function loadDecisions(decisions, slug) {
  if (!decisions || decisions.schema !== "sync-decisions/1") throw new Error('The decisions file must have schema "sync-decisions/1".');
  if (slug && decisions.slug && decisions.slug !== slug) throw new Error(`The decisions file is for "${decisions.slug}", not "${slug}".`);
  return decisions;
}

/**
 * For each linked definition, the export's hash and the linked row's hash: {ddbKey: {export, row}}. Only entries
 * where the two differ are returned (a link brings the row's definition, which may not be this export's).
 */
export function linkHashes({ parsed, rowsByDb, decisions }) {
  const link = (decisions && decisions.link) || {};
  const out = {};
  for (const db of PLAN_DBS) {
    for (const def of (parsed.definitions[db] || [])) {
      if (!(def.ddbKey in link)) continue;
      const row = (rowsByDb[db] || []).find((r) => bare(r.pageId) === bare(link[def.ddbKey]));
      if (!row) continue;
      const hash = hashOf(def.raw);
      if (row.hash !== hash) out[def.ddbKey] = { export: hash, row: row.hash };
    }
  }
  return out;
}

const sameRow = (a, b) => a.kind === b.kind && (a.hash ?? null) === (b.hash ?? null) && (a.otherKey ?? null) === (b.otherKey ?? null);
const sameChar = (a, b) => ["kind", "key", "answer", "reason"].every((f) => (a[f] ?? null) === (b[f] ?? null));

function parseList(text) {
  if (!text) return [];
  try { const v = JSON.parse(text); return Array.isArray(v) ? v : []; } catch { return []; }
}

/**
 * rowPageIds: ddbKey -> page id (every key a row answers to, and each linked key). linkHashes: see above.
 * Returns counts of what was (or, with dryRun, would be) written, and any keys with no row yet.
 */
export async function recordDecisions(notion, { buildId, rowPageIds, decisions, now = new Date(), linkHashes: linked = {}, dryRun = false }) {
  const d = decisions || {};
  const at = now.toISOString();
  const missing = new Set();
  const pageOf = (key) => {
    const id = rowPageIds[key];
    if (!id) missing.add(key);
    return id || null;
  };

  // ---- what each row should gain ----
  const wanted = new Map(); // page id -> entries
  const want = (pageId, entry) => {
    if (!pageId) return;
    if (!wanted.has(pageId)) wanted.set(pageId, []);
    wanted.get(pageId).push(entry);
  };
  const accepted = new Set((d.acceptChanged || []).map((x) => x.ddbKey));
  for (const x of d.acceptChanged || []) want(pageOf(x.ddbKey), { kind: "accepted", hash: x.hash, at });
  for (const x of d.declineChanged || []) want(pageOf(x.ddbKey), { kind: "declined", hash: x.hash, at });
  for (const x of d.separate || []) want(pageOf(x.otherKey), { kind: "separate", otherKey: x.ddbKey, at });
  // A link plus a differing hash is a question already answered: keep the row's definition and do not ask again.
  for (const [ddbKey, h] of Object.entries(linked)) {
    if (accepted.has(ddbKey) || !h || h.export === h.row) continue;
    want(pageOf(ddbKey), { kind: "declined", hash: h.export, at });
  }

  // ---- review values and rows must be right before anything is written ----
  const review = Object.entries(d.review || {});
  for (const [key, value] of review) {
    if (!SHEET_SUPPORT.includes(value)) throw new Error(`Sheet Support for ${key} must be one of ${SHEET_SUPPORT.join(", ")}; got "${value}".`);
    if (!rowPageIds[key]) {
      if (dryRun) missing.add(key); else throw new Error(`Review names ${key}, which has no row.`);
    }
  }
  if (missing.size && !dryRun) throw new Error(`Decisions name definitions with no row: ${[...missing].join(", ")}.`);

  // ---- rows: Sync Decisions ----
  const rowWrites = [];
  for (const [pageId, entries] of wanted) {
    const page = await notion.pages.retrieve({ page_id: pageId });
    const have = parseList(plainValue(page.properties["Sync Decisions"]));
    const add = [];
    for (const e of entries) if (![...have, ...add].some((x) => sameRow(x, e))) add.push(e);
    if (add.length) rowWrites.push({ pageId, list: [...have, ...add] });
  }

  // ---- Sheet Support ----
  const reviewWrites = [];
  for (const [key, value] of review) {
    const pageId = rowPageIds[key];
    if (!pageId) continue;
    const page = await notion.pages.retrieve({ page_id: pageId });
    const cur = page.properties["Sheet Support"];
    if (!(cur && cur.select && cur.select.name === value)) reviewWrites.push({ pageId, value });
  }

  // ---- Character Build custom.syncDecisions ----
  let charWrite = null;
  const answers = d.character || [];
  if (answers.length) {
    if (!buildId && !dryRun) throw new Error("Character decisions need a Character Build page.");
    // A dry run before the Build page exists: every answer would be new.
    const build = buildId ? await readJson(notion, buildId) : { custom: {} };
    const have = (build.custom && build.custom.syncDecisions) || [];
    const add = [];
    for (const a of answers) if (![...have, ...add].some((x) => sameChar(x, a))) add.push({ kind: a.kind, key: a.key, answer: a.answer, reason: a.reason, at });
    if (add.length) {
      build.custom = { ...build.custom, syncDecisions: [...have, ...add] };
      charWrite = { build, added: add.length };
    }
  }

  const result = { dryRun, rows: rowWrites.length, character: charWrite ? charWrite.added : 0, reviewed: reviewWrites.length, missing: [...missing] };
  if (dryRun) return result;

  for (const w of rowWrites) await notion.pages.update({ page_id: w.pageId, properties: { "Sync Decisions": { rich_text: toRichTextChunks(JSON.stringify(w.list)) } } });
  for (const w of reviewWrites) await notion.pages.update({ page_id: w.pageId, properties: { "Sheet Support": { select: { name: w.value } } } });
  if (charWrite) await writeJson(notion, buildId, charWrite.build);
  return result;
}
