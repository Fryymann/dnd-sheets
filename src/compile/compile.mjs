// Character Build + game-data rows → sheet-data/1 (docs/sheet-data.md). Pure: no Notion calls.
// rows: {ddbKey: {db, ddbKey, name, legacy, raw, defaultTiming, defaultIntent, sheetDefaults}}
import { entryKey, slug } from "./keys.mjs";
import {
  htmlToText, timingOf, castingTime, rangeText, spellFromDdb, SKILLS,
  spellcastingAbility, casterClasses, spellBonus, saveBonuses, initiativeBonuses, skillBonuses, concentrationAdvantage,
  armorClass, isPrepared, freeCasts, lockedFeatures, featureKind, trainingSplit,
} from "dnd-core";
import { validate } from "../schema/validate.mjs";

const ORD = ["Cantrip", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th"];
const KIND_BLOCKS = ["attack", "spell", "action", "feature", "item"];

function setPath(obj, path, value) {
  const parts = path.split(".");
  let o = obj;
  for (const p of parts.slice(0, -1)) o = o[p] = o[p] && typeof o[p] === "object" ? o[p] : {};
  o[parts[parts.length - 1]] = structuredClone(value);
}
const getPath = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
// JSON with object keys sorted, so equal values compare equal regardless of key order.
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const rules = (meta, html) => ({ meta, text: htmlToText(html) });

// A spell's intent when its row has no Default Intent: DDB's own spell tags mapped onto the sheet's nine intents,
// plus Damage for any spell that deals damage. Tags with no clear intent (Combat, Biomancy) are dropped.
const DDB_TAG_INTENT = {
  Damage: "Damage", Control: "Control", Banishment: "Control", Negation: "Control", Buff: "Buff", Debuff: "Debuff",
  Warding: "Protect", Healing: "Heal", Movement: "Move", Teleportation: "Move", Detection: "Reveal", Scrying: "Reveal",
  Utility: "Utility", Creation: "Utility", Communication: "Utility", Exploration: "Utility", Environment: "Utility",
  Social: "Utility", Deception: "Utility", Shapechanging: "Utility", Summoning: "Utility",
};
export function intentFromDdb(raw) {
  const out = (raw && raw.tags || []).map((t) => DDB_TAG_INTENT[t]).filter(Boolean);
  if ((raw && raw.modifiers || []).some((m) => m.type === "damage")) out.unshift("Damage");
  return [...new Set(out)];
}

function spellMeta(raw) {
  const lvl = raw.level === 0 ? `${raw.school || ""} cantrip` : `${ORD[raw.level]}-level ${String(raw.school || "").toLowerCase()}`;
  const dur = raw.duration ? `${raw.concentration ? "Concentration, " : ""}${raw.duration.durationInterval || ""} ${raw.duration.durationUnit || raw.duration.durationType || ""}`.trim() : "";
  return [lvl.trim(), castingTime(raw.activation), rangeText(raw.range), dur].filter(Boolean).join(" · ");
}

// Apply a character override to an entry; returns the names of fields it changed.
function applyOverride(e, o) {
  const changed = [];
  for (const [k, v] of Object.entries(o)) {
    if (k === "key") continue;
    if (k === "intent") { e.intent = [...v]; changed.push("intent"); }
    else if (k === "intentAdd") { e.intent = [...new Set([...e.intent, ...v])]; changed.push("intent"); }
    else if (k === "note") { e.note = v; changed.push("note"); }
    else if (k === "noteAdd") { e.note = [e.note, v].filter(Boolean).join(" "); changed.push("note"); }
    else if (KIND_BLOCKS.includes(k) || k === "planner") { e[k] = { ...(e[k] || {}), ...v }; changed.push(k); }
    else { e[k] = v; changed.push(k); }
  }
  return [...new Set(changed)];
}

// The entries a character's sheet will have, with overrides applied. The single source of entry keys: the
// importer's and the merge's orphan checks use it too. Returns {entries, warnings}.
export function compileEntries(build, rows) {
  const ddb = build.ddb;
  const custom = build.custom || {};
  const row = (k) => rows[k] || null;
  const entries = [];

  // ---- spells ----
  // Prepared (spec 4.2): cantrips, always-prepared and free-cast spells, spells DDB flags, and every spell of a
  // chosen-at-level-up class. A character with no flag on any spell (an older export, Toki) has every spell prepared.
  const ability = spellcastingAbility(ddb, row);
  for (const s of ddb.spells || []) {
    const r = row(s.key);
    if (!r) continue;
    const sd = r.sheetDefaults || {};
    const prepared = isPrepared(ddb, s, r.raw.level);
    // A row's Sheet defaults win over DDB. Its dice or parts is the spell's whole damage, so it drops both derived ones.
    const derived = spellFromDdb(r.raw, { level: ddb.identity.level, ability });
    if (sd.spell && ("dice" in sd.spell || "parts" in sd.spell)) { delete derived.dice; delete derived.parts; }
    entries.push({
      key: entryKey("spell", r.name), kind: "spell", name: r.name,
      timing: r.defaultTiming || timingOf(r.raw.activation) || "Other", intent: (r.defaultIntent || []).length ? [...r.defaultIntent] : intentFromDdb(r.raw),
      planner: { ...(sd.planner || {}) }, src: s.source || "",
      rules: rules(spellMeta(r.raw), r.raw.description), legacy: !!r.legacy, ddbKey: s.key, overridden: [],
      spell: { ...derived, lvl: r.raw.level, range: rangeText(r.raw.range), ...(r.raw.concentration ? { conc: true } : {}),
        ...(sd.spell || {}), ...(s.alwaysPrepared ? { alwaysPrepared: true } : {}), prepared },
    });
  }

  // ---- features, feats and items that the character uses on their turn or wants findable ----
  const featureRefs = [...(ddb.features || []), ...(ddb.feats || []), ...(ddb.items || []).map((i) => ({ key: i.key, item: i }))];
  const done = new Set();
  for (const f of featureRefs) {
    if (done.has(f.key)) continue;
    done.add(f.key);
    const r = row(f.key);
    if (!r) continue;
    const sd = r.sheetDefaults || {};
    const activation = r.db === "items" ? null : timingOf(r.raw.activation);
    const timing = r.defaultTiming || activation;
    if (!timing) continue;
    const passive = timing === "Passive";
    if (passive && !(r.defaultIntent || []).length) continue;
    const name = f.item && f.item.customName ? f.item.customName : r.name;
    const kind = passive ? "feature" : "action";
    entries.push({
      key: entryKey(passive ? "feat" : "act", name), kind, name, timing, intent: [...(r.defaultIntent || [])],
      planner: { ...(sd.planner || {}) }, src: r.db === "items" ? "Item" : r.db === "feats" ? "Feat" : (r.raw.requiredLevel ? `Level ${r.raw.requiredLevel}` : ""),
      rules: rules(r.db === "items" ? [r.raw.rarity, r.raw.filterType].filter(Boolean).join(" · ") : (r.raw.snippet ? "" : ""), r.raw.description),
      legacy: !!r.legacy, ddbKey: f.key, overridden: [], [kind]: { ...(sd[kind] || {}) },
    });
  }

  // ---- extra entries (not in DDB) ----
  for (const x of custom.extraEntries || []) {
    const kind = x.kind || "action";
    const block = x[kind] || {};
    entries.push({
      key: x.key || entryKey(kind === "attack" ? "atk" : kind === "spell" ? "spell" : "act", x.name), kind, name: x.name,
      timing: x.timing || "Other", intent: kind === "attack" && !(x.intent || []).length ? ["Damage"] : [...(x.intent || [])],
      planner: { ...(x.planner || {}) }, src: x.src || "",
      rules: { meta: x.meta || "", text: x.rulesText || block.desc || block.note || "" },
      legacy: false, ddbKey: null, overridden: [], [kind]: kind === "spell" ? { prepared: true, ...structuredClone(block) } : structuredClone(block),
    });
  }

  // ---- overrides ----
  const warnings = [];
  const byKey = new Map(entries.map((e) => [e.key, e]));
  // A locked feature isn't an entry yet, but an override on it is kept: it applies once the feature unlocks.
  // Its kind (so its prefix) depends on timing, so allow both.
  const lockedKeys = new Set();
  for (const l of lockedFeatures(ddb, row)) for (const p of ["feat", "act"]) lockedKeys.add(entryKey(p, l.name));
  for (const [k, o] of Object.entries(custom.overrides || {})) {
    const e = byKey.get(k);
    if (!e) { if (lockedKeys.has(k)) continue; warnings.push({ code: "orphaned-override", key: k, message: `Override for ${k}, which this character no longer has.` }); continue; }
    e.overridden = applyOverride(e, o);
    if (o.key && o.key !== k) { byKey.delete(k); e.key = o.key; byKey.set(o.key, e); }
  }
  // Duplicate keys (e.g. an extra entry shadowing a DDB one): keep the last, which is the hand-made one.
  const unique = [...new Map(entries.map((e) => [e.key, e])).values()];
  const seenKeys = new Set();
  for (const e of entries) {
    if (seenKeys.has(e.key)) warnings.push({ code: "duplicate-key", key: e.key, message: `Two entries are called ${e.key}; the sheet shows only the last one (${e.src || e.name}). Rename one with an override's key.` });
    seenKeys.add(e.key);
  }

  return { entries: unique, warnings };
}

export function compile({ build, rows, character, now = new Date() }) {
  const ddb = build.ddb;
  const custom = build.custom || {};
  const row = (k) => rows[k] || null;
  const nameOf = (k) => (row(k) ? row(k).name : null);
  const { entries: unique, warnings } = compileEntries(build, rows);
  // ---- base values ----
  const items = (ddb.items || []).map((i) => ({ i, r: row(i.key) })).filter((x) => x.r);
  const ac = armorClass(ddb, row);
  const casters = casterClasses(ddb, row).map((c) => {
    const dc = spellBonus(ddb, "spell-save-dc", c.class), atk = spellBonus(ddb, "spell-attacks", c.class);
    return { class: c.class, kind: c.kind, preparedMax: c.preparedMax, ...(c.ability ? { ability: c.ability } : {}), ...(dc ? { dcBonus: dc } : {}), ...(atk ? { attackBonus: atk } : {}) };
  });
  const attackBonus = spellBonus(ddb, "spell-attacks"), dcBonus = spellBonus(ddb, "spell-save-dc");
  const training = trainingSplit(ddb.training);
  const skillBonusList = Object.keys(SKILLS).flatMap((skill) => skillBonuses(ddb, row, skill, { scaled: false }).map((p) => ({ skill, src: p.src, v: p.v })));

  const sheet = {
    schema: "sheet-data/1", compiledAt: now.toISOString(), characterId: character.notion.character, slug: character.slug,
    identity: { ...ddb.identity },
    abilities: { ...ddb.abilities }, prof: ddb.prof, saveProf: [...(ddb.saveProf || [])], saveBonuses: saveBonuses(ddb, row), skills: { ...(ddb.skills || {}) },
    ...(skillBonusList.length ? { skillBonuses: skillBonusList } : {}),
    ac, initiative: initiativeBonuses(ddb, row),
    speed: { ...ddb.speed }, hp: { max: ddb.hp.max, hitDie: (ddb.classes[0] || {}).hitDie, hitDice: ddb.identity.level, dice: ddb.hp.dice },
    senses: (ddb.senses || []).map((s) => ({ name: s.type, ft: s.ft })), defenses: { immunities: [...((ddb.defenses && ddb.defenses.immunities) || [])], resistances: [...((ddb.defenses && ddb.defenses.resistances) || [])] },
    training: Object.fromEntries(Object.entries(training).map(([k, v]) => [k, v.join(", ")])),
    spellcasting: { ability: spellcastingAbility(ddb, row), slots: [...(ddb.slots || [])], ...(ddb.pact ? { pact: { count: ddb.pact.count, level: ddb.pact.level } } : {}),
      ...(attackBonus ? { attackBonus } : {}), ...(dcBonus ? { dcBonus } : {}), ...(casters.length ? { casters } : {}) },
    // War Caster: advantage on the CON saves that keep concentration, named by the feat or item that gives it.
    ...(ddb.concAdvantage ? { concAdvantage: concentrationAdvantage(ddb, row) } : {}),
    resources: (ddb.actions || []).filter((a) => a.limitedUse && a.limitedUse.max).map((a) => ({ id: slug(a.name), name: a.name, max: a.limitedUse.max, reset: ["SR", "LR", "Day"].includes(a.limitedUse.reset) ? a.limitedUse.reset : "Special" })),
    effects: [], attacksPerAction: (ddb.features || []).some((f) => /^extra attack/i.test(nameOf(f.key) || "")) ? 2 : 1,
    currency: { ...ddb.currency },
    inventory: items.map(({ i, r }) => ({ name: i.customName || r.name, qty: i.qty, wt: r.raw.weight || 0, ...(r.raw.canEquip ? { canEq: true } : {}), ...(i.equipped ? { eq: true } : {}), ...(r.raw.magic ? { magic: true } : {}), ...(r.raw.rarity ? { rarity: r.raw.rarity } : {}), ...(i.note ? { note: i.note } : {}) })),
    entries: unique,
    features: [...(ddb.features || []), ...(ddb.feats || [])].map((f) => row(f.key)).filter(Boolean).map((r) => ({
      name: r.name, kind: featureKind(r),
      src: r.db === "feats" ? "Feat" : r.raw.requiredLevel ? `Level ${r.raw.requiredLevel}` : "", desc: htmlToText(r.raw.snippet || r.raw.description),
    })),
    // Features above the character's level: shown as "Coming later", never as entries or features.
    locked: lockedFeatures(ddb, row),
    modules: structuredClone(custom.modules || {}),
    warnings,
  };
  for (const f of custom.fixes || []) {
    // A fix made against a DDB value that has since changed (a level-up, say) still applies, but says so.
    if (f.ddbWas !== undefined) {
      const now = getPath(sheet, f.path);
      if (canon(now) !== canon(f.ddbWas)) warnings.push({ code: "stale-fix", key: f.path, message: `${f.path}: DDB now says ${JSON.stringify(now)} (it said ${JSON.stringify(f.ddbWas)} when this fix was made); the sheet still uses ${JSON.stringify(f.value)}. Check it and update or remove the fix.` });
    }
    setPath(sheet, f.path, f.value);
  }
  // Free casts DDB records on a spell (Fey Touched's Misty Step, once per long rest): a resource and spell.free,
  // unless an override already gave the spell its own. After the fixes, so a carried resources fix cannot drop one.
  for (const s of freeCasts(ddb, row)) {
    const e = sheet.entries.find((x) => x.kind === "spell" && x.ddbKey === s.key);
    if (!e || e.spell.free) continue;
    const id = `${e.key.slice("spell:".length)}-free`;
    if (!sheet.resources.some((r) => r.id === id)) sheet.resources.push({ id, name: `Free ${e.name}`, max: s.max, reset: s.reset });
    e.spell.free = id;
  }

  const v = validate("sheet-data/1", sheet);
  if (!v.ok) throw new Error(`Compiled sheet data for ${character.slug} is invalid:\n${v.errors.slice(0, 20).join("\n")}`);
  return sheet;
}
