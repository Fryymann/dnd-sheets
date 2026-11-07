// One-off: turn a prototype Build Data page (toki-sheet/2) into the new structure.
//   defaults      -> game-data rows (Default Timing, Default Intent, Sheet defaults block), keyed by DDB Key
//   overrides     -> custom.overrides, keyed by the entry key the compiler will produce
//   extraEntries  -> custom.extraEntries (no DDB match, and every attack: prototype attacks are hand-tuned)
//   fixes         -> custom.fixes, sheet-data paths whose prototype value the compiler can't derive or DDB gets wrong
//   modules       -> custom.modules
import { entryKey, slug } from "../compile/keys.mjs";

const TIME = { Attack: "Attack", Action: "Action", "Bonus Action": "Bonus Action", Reaction: "Reaction", Rider: "Rider", Movement: "Movement", Free: "Free", Passive: "Passive" };
const normTime = (t) => TIME[t] || "Other";
// Planner hints that hold for anyone who has the entry.
const GENERIC_PLANNER = ["grantsAdv", "advNote", "grantsAction", "moveFt", "once", "requires", "needsAttack"];
// Spell fields that describe the spell, not the caster.
const GENERIC_SPELL = ["dice", "save", "attack", "conc", "effect", "turn"];
// Prototype top-level blocks the compiler can't derive from DDB yet; carried as fixes so the sheet keeps them.
const SHEET_BLOCKS = ["resources", "effects", "ac", "initiative", "initiativeNote", "saveBonuses", "saveAdv", "attacksPerAction", "inspirationOnLR", "stealthDisadvantage", "training", "senses", "defenses", "otherPossessions", "traits"];

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const omit = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k, v]) => !keys.includes(k) && v !== undefined));
const isEmpty = (o) => !o || !Object.keys(o).length;
// JSON with object keys sorted, so equal values compare equal regardless of key order.
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

// lists: {spells|features|feats|items: [[name, ddbKey], ...]} -> lookup by name, tolerant of "(…)" suffixes.
export function buildIndex(lists) {
  const idx = {};
  for (const [db, pairs] of Object.entries(lists)) {
    idx[db] = new Map();
    for (const [name, key] of pairs) {
      idx[db].set(slug(name), { key, name });
      idx[db].set(slug(String(name).replace(/\s*\(.*\)\s*$/, "")), idx[db].get(slug(name)));
    }
  }
  return idx;
}
function find(index, dbs, name) {
  const candidates = [slug(name), slug(String(name).replace(/\s*\(.*\)\s*$/, ""))];
  for (const db of dbs) for (const c of candidates) if (index[db] && index[db].has(c)) return { db, ...index[db].get(c) };
  return null;
}

export function planMigration(proto, index, { ddb = null, extras = null } = {}) {
  const out = { defaults: {}, overrides: {}, extraEntries: [], fixes: [], modules: {}, unmatched: [] };
  const addDefault = (key, db, entry, d) => { out.defaults[key] = { db, entryKey: entry, ...d }; };
  const addOverride = (derivedKey, protoKey, o) => {
    const v = { ...o };
    if (protoKey !== derivedKey) v.key = protoKey;
    if (!isEmpty(v)) out.overrides[derivedKey] = { ...(out.overrides[derivedKey] || {}), ...v };
  };

  // ---- attacks: always extra entries (hand-tuned to-hit and damage pieces) ----
  for (const a of proto.attacks || []) {
    out.extraEntries.push({ key: entryKey("atk", a.name), kind: "attack", name: a.name, timing: a.castAction ? "Action" : "Attack", intent: a.intent && a.intent.length ? a.intent : ["Damage"], src: a.sub || "", attack: omit(a, ["name", "intent"]) });
  }

  // ---- spells ----
  for (const s of proto.spells || []) {
    const protoKey = entryKey("spell", s.name);
    const m = find(index, ["spells"], s.name);
    if (!m) {
      out.unmatched.push(s.name);
      out.extraEntries.push({ key: protoKey, kind: "spell", name: s.name, timing: normTime(s.time), intent: s.intent || [], src: s.src || "", spell: omit(s, ["name", "intent", "time", "src"]) });
      continue;
    }
    const sheetDefaults = {};
    const planner = pick(s, GENERIC_PLANNER);
    if (!isEmpty(planner)) sheetDefaults.planner = planner;
    const spell = pick(s, GENERIC_SPELL);
    if (!isEmpty(spell)) sheetDefaults.spell = spell;
    addDefault(m.key, "spells", entryKey("spell", m.name), { timing: normTime(s.time), intent: s.intent || [], sheetDefaults });
    const specific = omit(s, ["name", "intent", "time", "src", "lvl", "range", ...GENERIC_PLANNER, ...GENERIC_SPELL]);
    addOverride(entryKey("spell", m.name), protoKey, { ...(s.src ? { src: s.src } : {}), ...(isEmpty(specific) ? {} : { spell: specific }) });
  }

  // ---- actions ----
  for (const a of proto.actions || []) {
    const protoKey = entryKey("act", a.name);
    const m = find(index, ["features", "feats", "items"], a.name);
    if (!m) {
      out.extraEntries.push({ key: protoKey, kind: "action", name: a.name, timing: normTime(a.time), intent: a.intent || [], src: a.src || "", action: omit(a, ["name", "intent", "time", "src"]) });
      continue;
    }
    const planner = pick(a, GENERIC_PLANNER);
    addDefault(m.key, m.db, entryKey("act", m.name), { timing: normTime(a.time), intent: a.intent || [], sheetDefaults: isEmpty(planner) ? {} : { planner } });
    const specific = omit(a, ["name", "intent", "time", "src", ...GENERIC_PLANNER]);
    addOverride(entryKey("act", m.name), protoKey, isEmpty(specific) ? {} : { action: specific });
  }

  // ---- passive features with an intent: findable by purpose ----
  for (const f of proto.features || []) {
    if (!f.passive || !(f.intent && f.intent.length)) continue;
    const m = find(index, ["features", "feats"], f.name);
    if (!m) {
      out.extraEntries.push({ key: entryKey("feat", f.name), kind: "feature", name: f.name, timing: "Passive", intent: f.intent, src: f.src || "", feature: omit(f, ["name", "intent", "passive", "src"]) });
      continue;
    }
    if (!out.defaults[m.key]) addDefault(m.key, m.db, entryKey("feat", m.name), { timing: "Passive", intent: f.intent, sheetDefaults: {} });
    addOverride(entryKey("feat", m.name), entryKey("feat", f.name), { feature: { desc: f.desc } });
  }

  // ---- modules ----
  if (proto.atlas) out.modules.atlas = { config: proto.atlas };
  if (proto.tinker) out.modules.tinker = { config: proto.tinker };
  if (extras && Array.isArray(extras.extras) && extras.extras.length) out.modules.mounts = { config: { extras: extras.extras, companions: proto.companions || null } };
  if ((proto.attacks || []).some((a) => a.vsDragon)) out.modules["dragon-rider"] = { config: {} };

  // ---- fixes: sheet-only blocks, then DDB-derivable values that differ ----
  for (const k of SHEET_BLOCKS) if (proto[k] !== undefined) out.fixes.push({ path: k, value: proto[k], why: "Carried from the prototype sheet; not derived from DDB yet." });
  if (ddb) {
    const cmp = [
      ["abilities", proto.abilities, ddb.abilities],
      ["prof", proto.prof, ddb.prof],
      ["hp.max", proto.hp && proto.hp.max, ddb.hp && ddb.hp.max],
      ["speed", proto.speed, ddb.speed],
      ["skills", proto.skills, ddb.skills],
      ["saveProf", proto.saveProf && [...proto.saveProf].sort(), ddb.saveProf && [...ddb.saveProf].sort()],
      ["spellcasting.slots", proto.spellcasting && proto.spellcasting.slots, ddb.slots],
    ];
    for (const [path, mine, theirs] of cmp) {
      if (mine === undefined || canon(mine) === canon(theirs)) continue;
      out.fixes.push({ path, value: mine, ddbWas: path === "saveProf" ? ddb.saveProf : theirs, why: `Hand-checked on the prototype sheet; the DDB export says ${JSON.stringify(theirs)}.` });
    }
  }
  return out;
}

// Several characters' plans -> one set of row defaults. Where characters disagree on intent, the row keeps
// the intersection and each character whose intent differs gets a replacing override; timing likewise.
export function mergeDefaults(entries) {
  const defaults = {};
  const overrides = Object.fromEntries(entries.map((e) => [e.slug, { ...e.plan.overrides }]));
  const seen = {}; // ddbKey -> [{slug, d}]
  for (const { slug: s, plan } of entries) for (const [k, d] of Object.entries(plan.defaults)) (seen[k] ||= []).push({ slug: s, d });
  for (const [k, list] of Object.entries(seen)) {
    const first = list[0].d;
    const common = list.reduce((acc, { d }) => acc.filter((i) => (d.intent || []).includes(i)), [...(first.intent || [])]);
    defaults[k] = { ...first, intent: common, sheetDefaults: Object.assign({}, ...list.map(({ d }) => d.sheetDefaults || {})) };
    for (const { slug: s, d } of list) {
      const sameIntent = JSON.stringify(d.intent || []) === JSON.stringify(common);
      const sameTiming = d.timing === first.timing;
      if (sameIntent && sameTiming) continue;
      overrides[s][d.entryKey] = { ...(overrides[s][d.entryKey] || {}), ...(sameIntent ? {} : { intent: d.intent }), ...(sameTiming ? {} : { timing: d.timing }) };
    }
  }
  return { defaults, overrides };
}
