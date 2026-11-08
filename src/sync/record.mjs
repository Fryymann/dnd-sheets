// Records Ian's answers so they are not asked twice. This is the only code that writes Character Build `custom`, and
// it only appends to custom.syncDecisions; every other field is written back as it was read. It writes only on answers.
import { readJson, writeJson, toRichTextChunks } from "../notion/pages.mjs";
import { hashOf, plainValue } from "../import/rows.mjs";

export const SHEET_SUPPORT = ["Unreviewed", "Nothing needed", "Resource", "Per-turn pool", "Module candidate", "Module built"];
export const CHARACTER_KINDS = ["conflict", "ddb-mismatch"];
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

/**
 * For each accepted change, the row's hash before the import: {ddbKey: hash}, found by the row's keys or the link.
 * Recorded as superseded, so the export that brought the old definition does not reopen the question (spec 5.3).
 */
export function priorHashes({ rowsByDb, decisions }) {
  const link = (decisions && decisions.link) || {};
  const rows = Object.values(rowsByDb || {}).flat();
  const out = {};
  for (const x of (decisions && decisions.acceptChanged) || []) {
    const row = link[x.ddbKey] ? rows.find((r) => bare(r.pageId) === bare(link[x.ddbKey])) : rows.find((r) => (r.keys || []).includes(x.ddbKey));
    if (row && row.hash && row.hash !== x.hash) out[x.ddbKey] = row.hash;
  }
  return out;
}

/**
 * Ian's answers with names, for the import report (spec 4.7): what was linked to which row, which pairs were kept
 * separate, the accepted, declined (also those a link implies) and superseded hashes, the character answers and
 * the review values. Reads only its inputs.
 */
export function describeDecisions({ decisions, parsed, rowsByDb, linkHashes: linked = {}, priorHashes: prior = {} }) {
  const d = decisions || {};
  const defs = new Map(Object.values(parsed.definitions).flat().map((x) => [x.ddbKey, x.name]));
  const rows = Object.values(rowsByDb || {}).flat();
  const rowOfKey = (k) => rows.find((r) => (r.keys || []).includes(k)) || null;
  const nameOf = (k) => defs.get(k) || (rowOfKey(k) ? rowOfKey(k).name : k);
  const accepted = new Set((d.acceptChanged || []).map((x) => x.ddbKey));
  return {
    links: Object.entries(d.link || {}).map(([ddbKey, pageId]) => {
      const row = rows.find((r) => bare(r.pageId) === bare(pageId));
      return { ddbKey, name: nameOf(ddbKey), pageId, rowName: row ? row.name : null };
    }),
    separate: (d.separate || []).map((x) => ({ ddbKey: x.ddbKey, name: nameOf(x.ddbKey), otherKey: x.otherKey, otherName: nameOf(x.otherKey) })),
    accepted: (d.acceptChanged || []).map((x) => ({ ddbKey: x.ddbKey, name: nameOf(x.ddbKey), hash: x.hash })),
    declined: [
      ...(d.declineChanged || []).map((x) => ({ ddbKey: x.ddbKey, name: nameOf(x.ddbKey), hash: x.hash, byLink: false })),
      ...Object.entries(linked).filter(([k, h]) => !accepted.has(k) && h && h.export !== h.row).map(([k, h]) => ({ ddbKey: k, name: nameOf(k), hash: h.export, byLink: true })),
    ],
    superseded: Object.entries(prior).map(([k, hash]) => ({ ddbKey: k, name: nameOf(k), hash })),
    character: (d.character || []).map((a) => ({ kind: a.kind, key: a.key, answer: a.answer, reason: a.reason })),
    review: Object.entries(d.review || {}).map(([k, value]) => ({ ddbKey: k, name: nameOf(k), value })),
  };
}

const sameRow = (a, b) => a.kind === b.kind && (a.hash ?? null) === (b.hash ?? null) && (a.otherKey ?? null) === (b.otherKey ?? null);
const canon = (v) => JSON.stringify(v ?? null, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
const sameChar = (a, b) => canon(["kind", "key", "answer", "reason"].map((f) => a[f])) === canon(["kind", "key", "answer", "reason"].map((f) => b[f]));

// Empty text is an empty list. Anything else must be a JSON array: replacing text we cannot read would lose decisions.
function parseList(text, page) {
  if (!text || !String(text).trim()) return [];
  let v;
  try { v = JSON.parse(text); } catch { v = null; }
  if (!Array.isArray(v)) {
    const name = plainValue(page.properties.Name) || page.id;
    const db = (page.parent && (page.parent.data_source_id || page.parent.database_id)) || "unknown database";
    throw new Error(`The Sync Decisions of "${name}" (${page.id}, database ${db}) is not a JSON list, so it was not changed. Fix or clear it in Notion first. Nothing was written.`);
  }
  return v;
}

/**
 * Refuses a decisions file before anything is written, listing every problem: keys nobody knows, a link for a key
 * another row already answers to, and rows the answers would be recorded on whose Sync Decisions cannot be read.
 */
export function validateDecisions(decisions, { parsed, rowsByDb }) {
  const d = decisions || {};
  const defs = new Set(), reviewable = new Set(), rows = new Set();
  for (const [db, list] of Object.entries(parsed.definitions)) for (const x of list || []) { defs.add(x.ddbKey); if (db === "features" || db === "feats") reviewable.add(x.ddbKey); }
  for (const [db, list] of Object.entries(rowsByDb || {})) for (const r of list) for (const k of r.keys || []) { rows.add(k); if (db === "features" || db === "feats") reviewable.add(k); }
  const known = (k) => defs.has(k) || rows.has(k);
  const bad = [];
  const need = (where, k, ok = known) => { if (!ok(k)) bad.push(`${where}: ${k}`); };
  for (const k of Object.keys(d.link || {})) need("link", k);
  for (const x of d.separate || []) { need("separate", x.ddbKey); need("separate (otherKey)", x.otherKey); }
  for (const x of d.acceptChanged || []) need("acceptChanged", x.ddbKey);
  for (const x of d.declineChanged || []) need("declineChanged", x.ddbKey);
  for (const k of Object.keys(d.review || {})) need("review (must be a Feature or Feat)", k, (y) => reviewable.has(y));
  for (const a of d.character || []) if (!CHARACTER_KINDS.includes(a.kind)) bad.push(`character kind: ${a.kind}`);

  const allRows = Object.values(rowsByDb || {}).flat();
  const holdersOf = (k) => allRows.filter((r) => (r.keys || []).includes(k));
  const rowAt = (id) => allRows.find((r) => bare(r.pageId) === bare(id)) || null;
  const label = (r) => `"${r.name}" (${r.pageId})`;

  // A link may only add a key no other row answers to (it would otherwise resolve to two rows).
  const taken = [];
  for (const [k, target] of Object.entries(d.link || {})) {
    const t = rowAt(target);
    for (const r of holdersOf(k)) if (bare(r.pageId) !== bare(target)) taken.push(`link: ${k} already belongs to ${label(r)}, not ${t ? label(t) : target}`);
  }

  // Rows these answers are recorded on (record.mjs refuses to write over a list it cannot read).
  const touched = new Set();
  const viaKey = (k) => (d.link && d.link[k] ? [rowAt(d.link[k])].filter(Boolean) : holdersOf(k));
  for (const x of [...(d.acceptChanged || []), ...(d.declineChanged || [])]) viaKey(x.ddbKey).forEach((r) => touched.add(r));
  for (const x of d.separate || []) holdersOf(x.otherKey).forEach((r) => touched.add(r));
  for (const target of Object.values(d.link || {})) { const r = rowAt(target); if (r) touched.add(r); }
  const unreadable = [...touched].filter((r) => r.syncDecisionsUnreadable).map((r) => `${label(r)}: Sync Decisions is not a JSON list; fix or clear it in Notion first`);

  if (!bad.length && !taken.length && !unreadable.length) return;
  const L = [];
  if (bad.length) L.push("The decisions file has entries that match nothing, so nothing was written:", ...bad.map((b) => `- ${b}`));
  if (taken.length) L.push("The decisions file links keys that already belong to another row, so nothing was written:", ...taken.map((b) => `- ${b}`));
  if (unreadable.length) L.push("Rows the decisions would be recorded on cannot be read, so nothing was written:", ...unreadable.map((b) => `- ${b}`));
  throw new Error(L.join("\n"));
}

/**
 * rowPageIds: ddbKey -> page id (every key a row answers to, and each linked key). linkHashes, priorHashes: see
 * above. ddb: the `ddb` half the importer just wrote; the Build is written with it, so a stale read of the page
 * cannot put the old one back. Returns counts of what was (or, with dryRun, would be) written, and any keys with no row yet.
 */
export async function recordDecisions(notion, { buildId, rowPageIds, decisions, now = new Date(), linkHashes: linked = {}, priorHashes: prior = {}, ddb = null, dryRun = false }) {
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
  for (const x of d.acceptChanged || []) {
    const pageId = pageOf(x.ddbKey);
    want(pageId, { kind: "accepted", hash: x.hash, at });
    if (prior[x.ddbKey] && prior[x.ddbKey] !== x.hash) want(pageId, { kind: "superseded", hash: prior[x.ddbKey], at });
  }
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
    const have = parseList(plainValue(page.properties["Sync Decisions"]), page);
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
      if (ddb) build.ddb = ddb;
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
