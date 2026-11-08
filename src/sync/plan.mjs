// The sync plan: a parsed DDB export compared with what Notion has, as a sync-plan/1 object (spec sections 4-5).
// Pure: no Notion calls. scripts/sync-plan.mjs loads the inputs and prints formatPlan(plan).
import { parseExport } from "../ddb/parse-export.mjs";
import { normName } from "./names.mjs";
import { hashOf, stableDefinition, plainValue, keysOf } from "../import/rows.mjs";
import { compileEntries, compile } from "../compile/compile.mjs";
import { entryKey, alwaysResolves } from "../compile/keys.mjs";

// The importer's order (rows referenced by relations first).
export const PLAN_DBS = ["classes", "species", "feats", "subclasses", "features", "backgrounds", "spells", "items"];
const LIST_KINDS = ["features", "lockedFeatures", "feats", "spells", "items", "creatures"];
const ABILITIES = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];
const UNREVIEWED = (s) => s == null || s === "Unreviewed";
const bare = (id) => String(id).replace(/-/g, "").toLowerCase();
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const EMPTY_CUSTOM = () => ({ overrides: {}, extraEntries: [], fixes: [], modules: {}, notes: {} });

// ---- name scope (spec 5.2) ----
// A class, subclass or species feature is compared only with features of the same parent. The level must match too
// (when both are known) only where the parent already has more than one row of that normalised name: every class
// repeats "Ability Score Improvement" at 4, 8, 12... and those are different features. A parent with one row of the
// name is still asked about at any level, so a re-release that moved a feature's level is not a silent new row.
// Every other database is compared database-wide.
const parentOf = (x) => x.subclassKey || x.classKey || x.speciesKey || null;
function sameScope(db, a, b, levelMatters) {
  if (db !== "features") return true;
  if (parentOf(a) !== parentOf(b)) return false;
  return !levelMatters || a.level == null || b.level == null || a.level === b.level;
}
const scopeKey = (db, x) => (db === "features" ? `${parentOf(x) ?? ""}|${x.level ?? ""}` : "");
// Raw fields that say which DDB record a definition is, not what its rules say.
const IDENTITY_FIELDS = new Set(["id", "definitionKey", "slug", "sources", "moreDetailsUrl", "entityTypeId"]);

function normDecisions(decisions, custom) {
  const d = decisions || {};
  return {
    link: d.link || {},
    separate: d.separate || [],
    acceptChanged: d.acceptChanged || [],
    declineChanged: d.declineChanged || [],
    character: [...(d.character || []), ...((custom && custom.syncDecisions) || [])],
    review: d.review || {},
  };
}

// The rules fields of two raw definitions that differ (ignoring the per-character ones the hash ignores, and the
// identity fields). identityOnly: only identity fields differ, so the rules text is unchanged.
function diffFields(row, def) {
  if (row.raw && typeof row.raw === "object") {
    const a = stableDefinition(row.raw);
    const b = stableDefinition(def.raw);
    const all = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => canon(a[k]) !== canon(b[k])).sort();
    const fields = all.filter((k) => !IDENTITY_FIELDS.has(k));
    return { fields, identityOnly: !fields.length && all.length > 0 };
  }
  // The stored definition was not loaded: say what the row's properties show.
  return { fields: [...(row.name !== def.name ? ["name"] : []), ...(!!row.legacy !== !!def.legacy ? ["isLegacy"] : [])], identityOnly: false };
}
const ANSWER_KINDS = new Set(["accepted", "declined", "superseded"]);

const lists = (d) => {
  if (!d) return Object.fromEntries(LIST_KINDS.map((k) => [k, []]));
  const items = [...new Map((d.items || []).map((i) => [i.key, { key: i.key, customName: i.customName || null }])).values()];
  return {
    features: (d.features || []).map((f) => ({ key: f.key, level: f.level })),
    lockedFeatures: (d.lockedFeatures || []).map((f) => ({ key: f.key, level: f.level, unlock: f.unlock })),
    feats: (d.feats || []).map((f) => ({ key: f.key })),
    spells: (d.spells || []).map((s) => ({ key: s.key, source: s.source })),
    items,
    creatures: (d.creatures || []).map((c) => ({ key: `creature:${c.ddbId}:${c.name ?? ""}`, name: c.name || c.type, type: c.type })),
  };
};
const identOf = (d) => (d ? { level: d.identity.level, classLine: d.identity.classLine, species: d.identity.species, background: d.identity.background } : null);
const numbersOf = (d) => (d ? {
  "hp.max": d.hp && d.hp.max, ...Object.fromEntries(ABILITIES.map((a) => [`abilities.${a}`, d.abilities && d.abilities[a]])),
  slots: d.slots || [], pact: d.pact || null, "speed.walk": d.speed && d.speed.walk,
} : null);
const NUMBER_FIELDS = ["hp.max", ...ABILITIES.map((a) => `abilities.${a}`), "slots", "pact", "speed.walk"];

export function buildPlan({ envelope, parsed = null, build = null, rowsByDb = {}, identity = null, decisions = null, plays = null }) {
  parsed = parsed || parseExport(envelope);
  const after = parsed.ddb;
  const before = build && build.ddb ? build.ddb : null;
  const custom = { ...EMPTY_CUSTOM(), ...((build && build.custom) || {}) };
  const dec = normDecisions(decisions, custom);
  const rowsOf = (db) => rowsByDb[db] || [];

  // ---- index rows by every key they answer to (last one wins, as in the importer) ----
  const index = {};
  const keyCollisions = [];
  for (const db of PLAN_DBS) {
    const holders = new Map();
    for (const r of rowsOf(db)) for (const k of r.keys || []) {
      if (!holders.has(k)) holders.set(k, []);
      if (!holders.get(k).includes(r)) holders.get(k).push(r);
    }
    index[db] = new Map([...holders].map(([k, rs]) => [k, rs[rs.length - 1]]));
    for (const [k, rs] of holders) if (rs.length > 1) keyCollisions.push({ db, name: rs[0].name, key: k, rows: rs.map((r) => ({ pageId: r.pageId, ddbKey: r.keys[0] })) });
  }

  // ---- names, for the summary ----
  const defByKey = new Map();
  for (const db of PLAN_DBS) for (const d of parsed.definitions[db] || []) if (!defByKey.has(d.ddbKey)) defByKey.set(d.ddbKey, { db, d });
  const rowByAnyKey = (k) => { for (const db of PLAN_DBS) { const r = index[db].get(k); if (r) return r; } return null; };
  const nameOf = (k) => (defByKey.get(k) ? defByKey.get(k).d.name : rowByAnyKey(k) ? rowByAnyKey(k).name : k);

  // ---- rows: create, near-match, changed ----
  const create = [], nearMatch = [], changed = [];
  const resolved = new Map(); // ddbKey -> existing row (by key, alias or a recorded link)
  const created = new Set();
  const touched = new Set(); // rows this export resolves to or compares names with
  const separateKeys = new Set(dec.separate.map((s) => s.ddbKey));
  // An accepted change records the row's earlier hash as superseded, so the character that brought it is not asked.
  const answered = (row, ddbKey, hash) =>
    (row.syncDecisions || []).some((x) => ANSWER_KINDS.has(x.kind) && x.hash === hash)
    || [...dec.acceptChanged, ...dec.declineChanged].some((x) => x.ddbKey === ddbKey && (x.hash == null || x.hash === hash));

  // The row a key resolves to: by DDB Key or alias, or by a recorded link decision.
  const resolveKey = (db, k) => {
    if (!k) return null;
    const r = index[db].get(k);
    if (r) return r;
    return dec.link[k] ? rowsOf(db).find((x) => bare(x.pageId) === bare(dec.link[k])) || null : null;
  };
  // Rows' parent keys are the parent row's primary key; the export may know that parent by an alias or a link.
  const parentRowKey = (db, k) => { const r = resolveKey(db, k); return r ? r.keys[0] : k || null; };
  const scopeOfDef = (def) => {
    const p = def.props || {};
    return { ...p, classKey: parentRowKey("classes", p.classKey), subclassKey: parentRowKey("subclasses", p.subclassKey), speciesKey: parentRowKey("species", p.speciesKey) };
  };

  // Resolve every definition first, so a row another definition of this export owns is never offered as a link.
  const owned = {}; // db -> Set(pageId)
  for (const db of PLAN_DBS) {
    owned[db] = new Set();
    for (const def of parsed.definitions[db] || []) {
      const row = resolveKey(db, def.ddbKey);
      if (row) { resolved.set(def.ddbKey, row); owned[db].add(row.pageId); touched.add(row); }
    }
  }

  for (const db of PLAN_DBS) {
    for (const def of parsed.definitions[db] || []) {
      const row = resolved.get(def.ddbKey) || null;
      if (row) {
        const hash = hashOf(def.raw);
        if (row.hash !== hash && !answered(row, def.ddbKey, hash)) {
          const { fields, identityOnly } = diffFields(row, def);
          const c = { db, ddbKey: def.ddbKey, name: def.name, hash, pageId: row.pageId, fields };
          if (identityOnly) c.identityOnly = true;
          // Same definition, but the row was hashed under an older hash rule (scripts/rehash-rows.mjs clears these).
          if (row.raw && typeof row.raw === "object" && hashOf(row.raw) === hash) c.staleHash = true;
          changed.push(c);
        }
        continue;
      }
      // No row answers to this key. A same-name row is a question, unless it was answered already. A link brings the
      // row's definition from another character, so a link is asked once here and any hash difference shows on the
      // next plan as a changed row.
      const n = normName(def.name);
      const scope = scopeOfDef(def);
      const sameName = rowsOf(db).filter((r) => normName(r.name) === n && sameScope(db, scope, r, false));
      for (const r of sameName) touched.add(r);
      const levelMatters = sameName.length > 1;
      const cands = separateKeys.has(def.ddbKey) ? [] : sameName.filter((r) => !owned[db].has(r.pageId) && sameScope(db, scope, r, levelMatters)
        && !(r.syncDecisions || []).some((x) => x.kind === "separate" && x.otherKey === def.ddbKey));
      if (cands.length) {
        const best = cands.find((r) => !!r.legacy === !!def.legacy) || cands[0];
        const brief = (r) => ({ pageId: r.pageId, ddbKey: r.keys[0], name: r.name, legacy: !!r.legacy });
        // Two rows of one name and legacy flag (Bob's Fighter and Toki's Paladin Weapon Mastery) can play differently:
        // with more than one, nothing is recommended until someone compares the text.
        const sameLegacy = cands.filter((r) => !!r.legacy === !!def.legacy).length;
        const others = cands.filter((r) => r !== best).map(brief);
        nearMatch.push({ db, ddbKey: def.ddbKey, name: def.name, hash: hashOf(def.raw), legacy: def.legacy,
          candidate: brief(best), ...(others.length ? { others } : {}),
          recommend: !!best.legacy === !!def.legacy && sameLegacy === 1 ? "link" : null });
        continue;
      }
      create.push({ db, ddbKey: def.ddbKey, name: def.name });
      created.add(`${db}/${def.ddbKey}`);
    }
  }

  // ---- character change summary (spec 5.1) ----
  const was = lists(before), now = lists(after);
  const named = (kind, x) => ({ ...x, name: kind === "creatures" ? x.name : (x.customName || nameOf(x.key)) });
  const added = {}, removed = {};
  for (const kind of LIST_KINDS) {
    const a = new Set(was[kind].map((x) => x.key)), b = new Set(now[kind].map((x) => x.key));
    added[kind] = now[kind].filter((x) => !a.has(x.key)).map((x) => named(kind, x));
    removed[kind] = was[kind].filter((x) => !b.has(x.key)).map((x) => named(kind, x));
  }
  const nb = numbersOf(before), na = numbersOf(after);
  const numbers = NUMBER_FIELDS.filter((f) => canon(nb ? nb[f] : null) !== canon(na[f])).map((f) => ({ field: f, before: nb ? nb[f] ?? null : null, after: na[f] ?? null }));

  // ---- conflicts (spec 5.4), checked against exactly the entries the compiled sheet will have ----
  const nextBuild = { schema: "character-build/1", ddb: after, custom };
  const compileRows = {};
  for (const [k, { db, d }] of defByKey) {
    const r = resolved.get(k);
    compileRows[k] = { db, ddbKey: k, name: d.name, legacy: d.legacy, raw: d.raw, sheetDefaults: {},
      defaultTiming: (r && r.defaultTiming) || null, defaultIntent: (r && r.defaultIntent) || [] };
  }
  const { entries, warnings } = compileEntries(nextBuild, compileRows);
  const entryKeys = new Set(entries.map((e) => e.key));
  const conflicts = [];
  const renamed = new Map(Object.entries(custom.overrides || {}).filter(([, o]) => o && o.key).map(([k, o]) => [k, o.key]));
  const playSteps = ((plays && plays.plays) || []).flatMap((p) => (p.steps || []).map((st) => ({ play: p.name || p.id || "a saved play", k: st.k }))).filter((s) => s.k);

  // Removed things with hand work on them.
  const handled = new Set();
  for (const kind of ["features", "lockedFeatures", "feats", "spells", "items"]) {
    for (const x of removed[kind]) {
      const names = [x.name, ...(kind === "items" && x.customName ? [x.customName] : [])];
      const eks = kind === "spells" ? names.map((n) => entryKey("spell", n)) : names.flatMap((n) => [entryKey("feat", n), entryKey("act", n)]);
      for (const ek of eks) {
        if (entryKeys.has(ek) || handled.has(ek)) continue;
        const what = [];
        if (custom.overrides && custom.overrides[ek]) what.push("an override");
        const live = renamed.get(ek) || ek;
        const usedIn = playSteps.filter((s) => s.k === ek || s.k === live).map((s) => s.play);
        if (usedIn.length) what.push(`saved plays (${[...new Set(usedIn)].join(", ")})`);
        if (!what.length) continue;
        handled.add(ek);
        if (live !== ek) handled.add(live);
        conflicts.push({ code: "removed-with-custom", key: ek, message: `${x.name} (${x.key}) is no longer in the export, but it has ${what.join(" and ")}.` });
      }
    }
  }
  for (const w of warnings) if (w.code === "orphaned-override" && !handled.has(w.key)) conflicts.push({ code: "orphan", key: w.key, message: w.message });
  for (const s of playSteps) {
    if (alwaysResolves(s.k) || entryKeys.has(s.k) || handled.has(s.k) || conflicts.some((c) => c.key === s.k)) continue;
    conflicts.push({ code: "orphan", key: s.k, message: `Saved play "${s.play}" uses ${s.k}, which this character will no longer have.` });
  }
  if ((custom.fixes || []).some((f) => f.ddbWas !== undefined)) {
    try {
      const sheet = compile({ build: nextBuild, rows: compileRows, character: { slug: "sync-plan", notion: { character: String((identity && identity.pageId) || "unknown") } }, now: new Date(0) });
      for (const w of sheet.warnings) if (w.code === "stale-fix") conflicts.push({ code: "stale-fix", key: w.key, message: w.message });
    } catch (e) {
      conflicts.push({ code: "stale-fix", key: "*", message: `Could not check custom.fixes against the export: ${e.message.split("\n")[0]}` });
    }
  }
  const decided = new Set(dec.character.filter((c) => c.kind === "conflict").map((c) => c.key));
  const openConflicts = conflicts.filter((c) => !decided.has(c.key));

  // ---- feature-review candidates (spec 5.5, 6.6): rows created now, and rows new to this character with no review
  // status yet. A row the character already had (as a feature, locked feature or feat) was offered before. ----
  const locked = new Set((after.lockedFeatures || []).map((l) => l.key));
  const hadBefore = new Set([...(before ? before.features || [] : []), ...(before ? before.lockedFeatures || [] : []), ...(before ? before.feats || [] : [])].map((x) => x.key));
  const review = [];
  for (const db of ["features", "feats"]) {
    for (const def of parsed.definitions[db] || []) {
      if (def.ddbKey in dec.review) continue;
      const r = resolved.get(def.ddbKey);
      if (created.has(`${db}/${def.ddbKey}`) || (r && !hadBefore.has(def.ddbKey) && UNREVIEWED(r.sheetSupport))) review.push({ db, ddbKey: def.ddbKey, name: def.name, locked: locked.has(def.ddbKey) });
    }
  }

  // Rows of this character (features, locked features, feats) that will still be Unreviewed after this sync's answers,
  // so review items not offered this time (the character had them before) are not lost.
  const stillUnreviewed = new Set();
  for (const db of ["features", "feats"]) {
    for (const def of parsed.definitions[db] || []) {
      if (def.ddbKey in dec.review) continue;
      const r = resolved.get(def.ddbKey);
      if (created.has(`${db}/${def.ddbKey}`)) stillUnreviewed.add(`${db}/${def.ddbKey}`);
      else if (r && UNREVIEWED(r.sheetSupport)) stillUnreviewed.add(r.pageId);
    }
  }

  // Rows this export touches whose Sync Decisions cannot be read: their answers would be lost, so they are asked
  // about (fixed in Notion), never treated as empty. Not suppressed by a character answer.
  const unreadable = [...touched].filter((r) => r.syncDecisionsUnreadable).map((r) => ({ code: "unreadable-sync-decisions", key: r.keys[0] || r.pageId,
    message: `The Sync Decisions of "${r.name}" (${r.pageId}) is not a JSON list, so its recorded answers cannot be read. Fix or clear it in Notion, then re-plan.` }));

  // ---- existing same-name rows (a cleanup list; nothing is merged) ----
  const separatedOn = (a, b) => (a.syncDecisions || []).some((x) => x.kind === "separate" && (b.keys || []).includes(x.otherKey));
  const inFile = (a, b) => dec.separate.some((s) => (a.keys || []).includes(s.ddbKey) && (b.keys || []).includes(s.otherKey));
  const keptSeparate = (a, b) => separatedOn(a, b) || separatedOn(b, a) || inFile(a, b) || inFile(b, a);
  const collisions = [];
  for (const db of PLAN_DBS) {
    const groups = new Map();
    for (const r of rowsOf(db)) {
      const n = normName(r.name || "");
      if (!n) continue;
      const g = `${scopeKey(db, r)}|${n}`;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(r);
    }
    for (const rs of groups.values()) {
      const distinct = [...new Map(rs.map((r) => [r.pageId, r])).values()];
      // A pair recorded as kept separate (either way round) is not a collision; a row stays listed only while it
      // has an unseparated same-name partner.
      const kept = distinct.filter((a) => distinct.some((b) => b !== a && !keptSeparate(a, b)));
      if (kept.length > 1) collisions.push({ db, name: kept[0].name, rows: kept.map((r) => ({ pageId: r.pageId, ddbKey: r.keys[0] })) });
    }
  }
  collisions.push(...keyCollisions);

  // ---- mechanical facts for the skill's rules checklist ----
  const className = new Map((after.classes || []).map((k) => [k.key, k.name]));
  const classOrder = (after.classes || []).map((k) => k.name);
  const asiLevels = (after.features || [])
    .filter((f) => normName(nameOf(f.key)) === "ability score improvement")
    .map((f) => ({ class: className.get(((defByKey.get(f.key) || {}).d || { props: {} }).props.classKey) || null, level: f.level }))
    .sort((a, b) => classOrder.indexOf(a.class) - classOrder.indexOf(b.class) || a.level - b.level);
  const facts = {
    classLevels: (after.classes || []).map((k) => ({ name: k.name, level: k.level, subclass: k.subclass })),
    asiLevels,
    slots: after.slots || [],
    pact: after.pact || null,
    legacyKeys: [...defByKey.values()].filter(({ d }) => d.legacy).map(({ db, d }) => ({ db, ddbKey: d.ddbKey, name: d.name })),
    counts: Object.fromEntries(LIST_KINDS.map((k) => [k, now[k].length])),
    checks: parsed.checks || [],
  };

  return {
    schema: "sync-plan/1",
    export: { exportedAt: envelope.exportedAt, characterId: Number(envelope.characterId), name: envelope.character ? envelope.character.name : null },
    identity,
    summary: { identity: { before: identOf(before), after: identOf(after) }, added, removed, numbers },
    rows: { create, nearMatch, changed },
    conflicts: [...unreadable, ...openConflicts],
    review,
    unreviewed: stillUnreviewed.size,
    collisions,
    facts,
  };
}

// ---- Notion pages -> the rows buildPlan reads ----
// null: the text is not a JSON list (the caller marks the row; record.mjs refuses to write over it).
function parseDecisions(text) {
  if (!text || !String(text).trim()) return [];
  try {
    const v = JSON.parse(text);
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

// pagesByDb: {db: [Notion page]}. Missing properties (DDB Aliases, Sync Decisions, Sheet Support, defaults) read as
// empty, so this works before the schema additions are applied.
export function rowsFromPages(pagesByDb) {
  const keyOfPage = new Map();
  for (const pages of Object.values(pagesByDb)) for (const p of pages) { const k = keysOf(p)[0]; if (k) keyOfPage.set(bare(p.id), k); }
  const rel = (p, name) => {
    const v = p.properties[name];
    const id = v && v.relation && v.relation[0] ? v.relation[0].id : null;
    return id ? keyOfPage.get(bare(id)) || null : null;
  };
  const out = Object.fromEntries(PLAN_DBS.map((db) => [db, []]));
  for (const [db, pages] of Object.entries(pagesByDb)) {
    out[db] = pages.map((p) => {
      const pr = p.properties;
      const ss = pr["Sheet Support"];
      const intent = pr["Default Intent"];
      const decisions = parseDecisions(plainValue(pr["Sync Decisions"]));
      return {
        pageId: p.id, keys: keysOf(p), name: plainValue(pr.Name) || "", legacy: plainValue(pr.Legacy) === true, hash: plainValue(pr["DDB Hash"]) || null,
        classKey: rel(p, "Class"), subclassKey: rel(p, "Subclass"), speciesKey: rel(p, "Species"),
        level: db === "features" && pr.Level && typeof pr.Level.number === "number" ? pr.Level.number : null,
        sheetSupport: ss && ss.select ? ss.select.name : null,
        syncDecisions: decisions || [],
        ...(decisions ? {} : { syncDecisionsUnreadable: true }),
        defaultTiming: plainValue(pr["Default Timing"]) || null,
        defaultIntent: intent && intent.multi_select ? intent.multi_select.map((o) => o.name) : [],
      };
    });
  }
  return out;
}

// ---- the readable summary (spec 4 step 4 reads it out) ----
const LIMIT = 12;
const few = (xs, f = (x) => x.name) => (xs.length > LIMIT ? `${xs.slice(0, LIMIT).map(f).join(", ")} and ${xs.length - LIMIT} more` : xs.map(f).join(", "));
const show = (v) => (v == null ? "none" : typeof v === "object" ? JSON.stringify(v) : String(v));

export function formatPlan(plan) {
  const L = [];
  const id = plan.identity || { match: "none" };
  const s = plan.summary;
  L.push(`Export: ${plan.export.name} (DDB ${plan.export.characterId}), exported ${plan.export.exportedAt}`);
  L.push(id.match === "id" ? `Identity: Characters row "${id.name}" (${id.pageId}), matched by DDB ID`
    : id.match === "name" ? `Identity: no row has this DDB ID; similar names: ${id.candidates.map((c) => `"${c.name}" (${c.pageId})`).join(", ")}. Ask Ian.`
      : "Identity: no Characters row matches. Ask Ian before creating one.");
  if (plan.facts.checks.length) L.push(`Export checks: ${plan.facts.checks.map((c) => c.code).join(", ")}`);

  L.push("", "## Character");
  const b = s.identity.before, a = s.identity.after;
  if (!b) L.push(`New to the system: ${a.classLine}, level ${a.level}, ${a.species}, ${a.background || "no background"}`);
  else if (JSON.stringify(b) === JSON.stringify(a)) L.push(`Identity unchanged: ${a.classLine}, level ${a.level}`);
  else for (const k of Object.keys(a)) if (show(a[k]) !== show(b[k])) L.push(`${k}: ${show(b[k])} -> ${show(a[k])}`);
  for (const [label, part] of [["Added", s.added], ["Removed", s.removed]]) {
    for (const [k, xs] of Object.entries(part)) {
      if (!xs.length) continue;
      const f = k === "features" ? (x) => `${x.name} (${x.level})` : k === "lockedFeatures" ? (x) => `${x.name} (${x.unlock})` : k === "spells" ? (x) => `${x.name} [${x.source}]` : (x) => x.name;
      L.push(`${label} ${k} (${xs.length}): ${few(xs, f)}`);
    }
  }
  if (s.numbers.length) L.push(`Numbers: ${s.numbers.map((n) => `${n.field} ${show(n.before)} -> ${show(n.after)}`).join("; ")}`);
  if (b && !s.numbers.length && !Object.values(s.added).some((x) => x.length) && !Object.values(s.removed).some((x) => x.length)) L.push("Nothing added or removed; numbers unchanged.");

  L.push("", "## Rows to create");
  const per = {};
  for (const c of plan.rows.create) per[c.db] = (per[c.db] || 0) + 1;
  L.push(plan.rows.create.length ? `${plan.rows.create.length}: ${Object.entries(per).map(([db, n]) => `${db} ${n}`).join(", ")}` : "none");

  L.push("", "## Near-matches");
  if (!plan.rows.nearMatch.length) L.push("none");
  const cand = (c) => `${c.name} (${c.ddbKey}${c.legacy ? ", 2014" : ""})`;
  for (const n of plan.rows.nearMatch) {
    const all = [n.candidate, ...(n.others || [])];
    const why = all.filter((c) => !!c.legacy === !!n.legacy).length > 1 ? "several rows share this name: compare their text" : "legacy differs";
    L.push(`- ${n.db}: ${n.name} (${n.ddbKey}${n.legacy ? ", 2014" : ""}) ~ existing ${all.map(cand).join(" or ")}; recommend ${n.recommend || `nothing (${why})`}`);
  }
  if (plan.rows.nearMatch.length) L.push("  A link uses the existing row's definition. If it differs from this export's, the next plan lists it under changed rows.");

  L.push("", "## Changed rows");
  if (!plan.rows.changed.length) L.push("none");
  for (const c of plan.rows.changed) {
    const what = c.staleHash ? "same definition; only the stored hash is old (re-hash clears it)"
      : c.identityOnly ? "rules text unchanged; only identity fields (id, slug, sources...) differ" : c.fields.join(", ") || "definition hash differs";
    L.push(`- ${c.db}: ${c.name} (${c.ddbKey}): ${what}`);
  }

  L.push("", "## Conflicts");
  if (!plan.conflicts.length) L.push("none");
  for (const c of plan.conflicts) L.push(`- ${c.code} ${c.key}: ${c.message}`);

  L.push("", "## Review candidates");
  const lockedN = plan.review.filter((r) => r.locked).length;
  L.push(plan.review.length ? `${plan.review.length} (${lockedN} locked): ${few(plan.review, (r) => r.name + (r.locked ? " (locked)" : ""))}` : "none");
  if (plan.unreviewed) L.push(`${plan.unreviewed} ${plan.unreviewed === 1 ? "row this character has is" : "rows this character has are"} still Unreviewed`);

  L.push("", "## Existing collisions");
  if (!plan.collisions.length) L.push("none");
  for (const c of plan.collisions) L.push(`- ${c.db}: ${c.key ? `key ${c.key} on ${c.rows.length} rows` : `"${c.name}" x${c.rows.length}`}: ${c.rows.map((r) => `${r.ddbKey} (${r.pageId})`).join(", ")}`);
  return L.join("\n");
}
