// DDB character export → {definitions, ddb, checks}.
//   definitions: rules data by game-data database key, unique by DDB definitionKey, with the raw definition.
//   ddb:         the `ddb` half of character-build/1 — what this character has, by reference.
// Field logic ported from toki_sheet/distill.py, including its fixes for DDB's misleading fields
// (isGranted, spellSlots.available, prepared, magic bonuses in names). See src/ddb/checks.mjs.
import { runChecks } from "./checks.mjs";

const STAT = { 1: "STR", 2: "DEX", 3: "CON", 4: "INT", 5: "WIS", 6: "CHA" };
const LONG = { STR: "strength", DEX: "dexterity", CON: "constitution", INT: "intelligence", WIS: "wisdom", CHA: "charisma" };
const SKILLS = {
  Acrobatics: "DEX", "Animal Handling": "WIS", Arcana: "INT", Athletics: "STR", Deception: "CHA", History: "INT", Insight: "WIS",
  Intimidation: "CHA", Investigation: "INT", Medicine: "WIS", Nature: "INT", Perception: "WIS", Performance: "CHA",
  Persuasion: "CHA", Religion: "INT", "Sleight of Hand": "DEX", Stealth: "DEX", Survival: "WIS",
};
const RESET = { 1: "SR", 2: "LR", 3: "Day", 4: "Special" };
// DDB activationType → sheet timing
const ACTIVATION = { 1: "Action", 2: "Free", 3: "Bonus Action", 4: "Reaction", 6: "Other", 7: "Other", 8: "Other" };
const SCHOOLS_FROM_TEXT = (s) => s || null;
// Full-caster slots by caster level (multiclass pooling).
const SLOT_TABLE = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1],
];
// Regular spell slots (2024 multiclass rules) and Warlock Pact Magic, from the export's character.classes.
// A class counts as a caster when its class or subclass definition has canCastSpells. The Warlock never
// pools: its table row is its pact slots (one non-zero entry; index + 1 is the slot level).
export function spellSlots(classes) {
  let pact = null;
  const casters = [];
  for (const k of classes || []) {
    const def = k.definition || {};
    const sub = k.subclassDefinition || null;
    if (def.name === "Warlock") {
      const row = ((def.spellRules && def.spellRules.levelSpellSlots) || [])[k.level] || [];
      const i = row.findIndex((n) => n);
      if (i >= 0) pact = { count: row[i], level: i + 1 };
      continue;
    }
    if (def.canCastSpells) casters.push({ level: k.level, rules: def.spellRules });
    else if (sub && sub.canCastSpells) casters.push({ level: k.level, rules: sub.spellRules || def.spellRules });
  }
  const usable = casters.filter((k) => k.rules && (k.rules.levelSpellSlots || []).length);
  if (!usable.length) return { slots: [], pact };
  if (usable.length === 1) {
    const t = usable[0].rules.levelSpellSlots;
    return { slots: (t[Math.min(usable[0].level, t.length - 1)] || []).filter((n) => n), pact };
  }
  let level = 0;
  for (const k of usable) {
    const div = k.rules.multiClassSpellSlotDivisor || 1;
    level += k.rules.multiClassSpellSlotRounding === 2 ? Math.ceil(k.level / div) : Math.floor(k.level / div);
  }
  return { slots: level ? SLOT_TABLE[Math.min(level, 20) - 1].slice() : [], pact };
}
// How each casting class prepares spells; the class decides (a class DDB stores as "known", like the Paladin, still prepares).
const CASTER_KIND = {
  Wizard: "spellbook", Cleric: "classList", Druid: "classList", Paladin: "classList", Ranger: "classList", Artificer: "classList",
  Bard: "chosen", Sorcerer: "chosen", Warlock: "chosen",
};
const mod = (score) => Math.floor((score - 10) / 2);
const slugish = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function sourceText(sources) {
  return (sources || []).filter((s) => s.sourceType === 1).map((s) => `DDB source ${s.sourceId}${s.pageNumber ? " p." + s.pageNumber : ""}`).join(", ");
}
export function timingOf(activation) {
  return activation && activation.activationType ? ACTIVATION[activation.activationType] || "Other" : null;
}
export function castingTime(activation) {
  if (!activation || !activation.activationType) return "";
  const t = activation.activationTime || 1;
  const unit = { 1: "Action", 2: "No Action", 3: "Bonus Action", 4: "Reaction", 6: "Minute", 7: "Hour", 8: "Special" }[activation.activationType] || "Special";
  return (activation.activationType === 6 || activation.activationType === 7) ? `${t} ${unit}${t > 1 ? "s" : ""}` : unit;
}
export function rangeText(r) {
  if (!r) return "";
  const base = r.origin === "Ranged" ? `${r.rangeValue} ft` : r.origin || "";
  return r.aoeType ? `${base} (${r.aoeValue} ft ${r.aoeType})` : base;
}
function stripNested(def, ...keys) {
  const copy = { ...def };
  for (const k of keys) delete copy[k];
  return copy;
}

export function parseExport(envelope) {
  if (!envelope || envelope.source !== "dndbeyond-character-v5") {
    throw new Error(`Unknown export source "${envelope && envelope.source}"; expected "dndbeyond-character-v5".`);
  }
  const c = envelope.character;
  const definitions = { spells: [], items: [], classes: [], subclasses: [], features: [], species: [], feats: [], backgrounds: [] };
  const seen = new Map(); // db -> Map(ddbKey -> definition)
  function add(db, raw, props) {
    if (!seen.has(db)) seen.set(db, new Map());
    const m = seen.get(db);
    const key = raw.definitionKey;
    if (m.has(key)) {
      Object.assign(m.get(key).props, Object.fromEntries(Object.entries(props).filter(([, v]) => v !== undefined && v !== null)));
      return m.get(key);
    }
    const d = { ddbKey: key, name: raw.name || raw.fullName, legacy: raw.isLegacy === true, homebrew: raw.isHomebrew === true, source: sourceText(raw.sources), props, raw };
    m.set(key, d);
    definitions[db].push(d);
    return d;
  }

  // ---- modifiers (all apply; isGranted only says whether DDB or the player chose it) ----
  // Except one DDB lie: a class taken after the first lists its level-1 traits with availableToMulticlass:false
  // (Dyp's Warlock WIS and CHA saves). DDB's own sheet drops them, and so do we.
  const laterClassFeatures = new Set((c.classes || []).filter((k) => c.classes.length > 1 && !k.isStartingClass)
    .flatMap((k) => (k.classFeatures || []).map((f) => f.definition.id)));
  const mods = Object.values(c.modifiers || {}).flatMap((g) => g || [])
    .filter((m) => !(m.availableToMulticlass === false && laterClassFeatures.has(m.componentId)));
  const by = (type, sub) => mods.filter((m) => m.type === type && (sub === undefined || m.subType === sub));
  const bonus = (sub) => by("bonus", sub).reduce((t, m) => t + (typeof (m.fixedValue ?? m.value) === "number" ? (m.fixedValue ?? m.value) : 0), 0);

  // ---- abilities ----
  const abilities = {};
  for (const s of c.stats) abilities[STAT[s.id]] = s.value || 10;
  for (const s of c.bonusStats || []) if (s.value) abilities[STAT[s.id]] += s.value;
  for (const s of c.overrideStats || []) if (s.value) abilities[STAT[s.id]] = s.value;
  for (const a of Object.keys(LONG)) abilities[a] += bonus(`${LONG[a]}-score`);

  const level = c.classes.reduce((t, k) => t + k.level, 0);
  const prof = 2 + Math.floor((level - 1) / 4);
  // DDB limited uses: a fixed number, plus the proficiency bonus or an ability modifier (Dark One's Own Luck: CHA,
  // minimum once) when the definition says so.
  const usesMax = (lu) => {
    const fixed = (lu.maxUses || 0) + (lu.useProficiencyBonus ? prof : 0);
    return lu.statModifierUsesId ? Math.max(1, fixed + Math.floor((abilities[STAT[lu.statModifierUsesId]] - 10) / 2)) : fixed;
  };

  // ---- classes, subclasses, features ----
  const classes = [];
  const features = [];
  const lockedFeatures = [];
  for (const k of c.classes) {
    const cd = add("classes", stripNested(k.definition, "classFeatures"), {
      hitDie: k.definition.hitDice, spellcastingAbility: STAT[k.definition.spellCastingAbilityId] || null,
    });
    let sub = null;
    if (k.subclassDefinition) {
      // Its classFeatures are keyless summaries of entries in k.classFeatures; the full ones are used below.
      sub = add("subclasses", stripNested(k.subclassDefinition, "classFeatures"), { classKey: cd.ddbKey });
    }
    for (const cf of k.classFeatures || []) {
      const f = cf.definition;
      const isSub = !!(k.subclassDefinition && f.classId === k.subclassDefinition.id);
      const fd = add("features", f, { kind: isSub ? "Subclass" : "Class", level: f.requiredLevel, classKey: cd.ddbKey, subclassKey: isSub ? sub.ddbKey : null, timing: timingOf(f.activation) });
      if (f.requiredLevel <= k.level) features.push({ key: fd.ddbKey, level: f.requiredLevel });
      else lockedFeatures.push({ key: fd.ddbKey, level: f.requiredLevel, unlock: `${k.definition.name} ${f.requiredLevel}` });
    }
    const kind = CASTER_KIND[k.definition.name];
    const rules = k.definition.spellRules || {};
    // Paladin and Warlock ship an empty levelPreparedSpellMaxes; their limit is in levelSpellKnownMaxes.
    const preparedMax = ((rules.levelPreparedSpellMaxes || []).length ? rules.levelPreparedSpellMaxes : rules.levelSpellKnownMaxes || [])[k.level];
    classes.push({ name: k.definition.name, level: k.level, key: cd.ddbKey, caster: kind ? { kind, preparedMax } : null, subclass: sub ? sub.name : null, subclassKey: sub ? sub.ddbKey : null, hitDie: k.definition.hitDice, hitDiceUsed: k.hitDiceUsed || 0 });
  }

  // ---- species ----
  const race = c.race;
  const sp = add("species", stripNested(race, "racialTraits"), { size: race.size || null, speed: race.weightSpeeds && race.weightSpeeds.normal ? race.weightSpeeds.normal.walk : null });
  for (const t of race.racialTraits || []) {
    const f = t.definition;
    const fd = add("features", f, { kind: "Species", level: f.requiredLevel || 1, speciesKey: sp.ddbKey, timing: timingOf(f.activation) });
    features.push({ key: fd.ddbKey, level: f.requiredLevel || 1 });
  }

  // ---- feats ----
  const featById = new Map();
  const feats = [];
  for (const f of c.feats || []) {
    const d = f.definition;
    const fd = add("feats", d, { category: (d.categories || []).map((x) => x.tagName).filter(Boolean).join(", ") || null, repeatable: !!d.isRepeatable, timing: timingOf(d.activation) });
    featById.set(d.id, fd);
    feats.push({ key: fd.ddbKey });
  }

  // ---- background ----
  let background = null;
  if (c.background && c.background.definition) {
    const bd = c.background.definition;
    const featIds = (bd.grantedFeats || []).flatMap((g) => g.featIds || []);
    const origin = featIds.map((id) => featById.get(id)).find(Boolean);
    background = add("backgrounds", bd, { originFeatKey: origin ? origin.ddbKey : null });
  }

  // ---- spells ----
  const spells = new Map();
  function addSpell(entry, source, group = "class") {
    const d = entry.definition;
    if (!d || !d.definitionKey) return;
    const sd = add("spells", d, {
      level: d.level, school: SCHOOLS_FROM_TEXT(d.school), castingTime: castingTime(d.activation), range: rangeText(d.range),
      concentration: !!d.concentration, ritual: !!d.ritual, timing: timingOf(d.activation), classes: [],
    });
    if (/^[A-Z]/.test(source) && !sd.props.classes.includes(source) && c.classes.some((k) => k.definition.name === source)) sd.props.classes.push(source);
    const free = freeCast(entry, group);
    const prev = spells.get(sd.ddbKey);
    if (prev) { prev.alwaysPrepared = prev.alwaysPrepared || !!entry.alwaysPrepared; prev.prepared = prev.prepared || !!entry.prepared; if (free && !prev.free) prev.free = free; return; }
    spells.set(sd.ddbKey, { key: sd.ddbKey, source, prepared: !!entry.prepared, alwaysPrepared: !!entry.alwaysPrepared, ...(free ? { free } : {}) });
  }
  // A spell a feat, species or background lets the character cast without a slot, a counted number of times
  // (Fey Touched's Misty Step: once per long rest). Item spells are left out: their charges are usually one shared pool.
  function freeCast(entry, group) {
    const lu = entry.limitedUse;
    if (entry.usesSpellSlot !== false || !lu || !["feat", "race", "background"].includes(group)) return null;
    const max = usesMax(lu);
    return max > 0 ? { max, reset: RESET[lu.resetType] || "Special" } : null;
  }
  // Which class owns a class-group spell: the class whose feature granted it, directly or through a chosen class option.
  const ownerOfFeature = new Map();
  for (const k of c.classes) for (const cf of k.classFeatures || []) ownerOfFeature.set(cf.definition.id, k.definition.name);
  const optionById = new Map(((c.options && c.options.class) || []).map((o) => [o.definition.id, o]));
  const classSource = (componentId) => ownerOfFeature.get(componentId)
    || (optionById.has(componentId) ? ownerOfFeature.get(optionById.get(componentId).componentId) : null)
    || "Class";
  const classById = new Map(c.classes.map((k) => [k.id, k.definition.name]));
  for (const g of c.classSpells || []) for (const s of g.spells || []) addSpell(s, classById.get(g.characterClassId) || "Class");
  for (const [group, list] of Object.entries(c.spells || {})) {
    for (const s of list || []) {
      let source = group[0].toUpperCase() + group.slice(1);
      if (group === "feat") { const f = featById.get(s.componentId); if (f) source = "Feat: " + f.name; }
      if (group === "class") source = classSource(s.componentId);
      addSpell(s, source, group);
    }
  }

  // ---- inventory ----
  const cv = {};
  for (const v of c.characterValues || []) {
    if ((v.typeId === 8 || v.typeId === 9) && v.value) (cv[String(v.valueId)] ||= {})[v.typeId === 8 ? "name" : "note"] = v.value;
  }
  const items = [];
  for (const i of c.inventory || []) {
    const d = i.definition;
    const dmg = d.damage && d.damage.diceString ? `${d.damage.diceString} ${d.damageType || ""}`.trim() : d.fixedDamage ? String(d.fixedDamage) : "";
    const idf = add("items", d, {
      category: d.filterType || d.type || null, rarity: d.rarity || null, attunement: !!d.canAttune, weight: d.weight ?? null,
      damage: dmg, properties: (d.properties || []).map((p) => p.name),
    });
    const custom = cv[String(i.id)] || {};
    items.push({ key: idf.ddbKey, id: i.id, qty: i.quantity, equipped: !!i.equipped, attuned: !!i.isAttuned, customName: custom.name || null, note: custom.note || null });
  }

  // ---- proficiencies ----
  const saveProf = Object.keys(LONG).filter((a) => by("proficiency", `${LONG[a]}-saving-throws`).length);
  const skills = {};
  for (const name of Object.keys(SKILLS)) {
    const sub = slugish(name);
    const rank = by("expertise", sub).length ? 2 : by("proficiency", sub).length ? 1 : by("half-proficiency", sub).length ? 0.5 : 0;
    if (rank) skills[name] = rank;
  }
  const profNames = (type) => [...new Set(by(type).map((m) => m.friendlySubtypeName).filter(Boolean))];
  const skillSlugs = new Set(Object.keys(SKILLS).map(slugish));
  const training = {
    proficiencies: profNames("proficiency").filter((n) => !/Saving Throws$/.test(n) && !skillSlugs.has(slugish(n))),
    languages: profNames("language"),
  };
  const masteries = profNames("weapon-mastery");
  const bonuses = by("bonus").filter((m) => typeof (m.fixedValue ?? m.value) === "number").map((m) => ({ subType: m.subType, value: m.fixedValue ?? m.value, src: m.friendlyTypeName || null, componentId: m.componentId }));
  // A restriction ("while in your Aura of Protection.") is kept as a note, since the defense applies only then.
  const defenseList = (type) => [...new Set(by(type).filter((m) => m.friendlySubtypeName)
    .map((m) => m.friendlySubtypeName + (m.restriction ? ` (${m.restriction.trim().replace(/\.$/, "")})` : "")))];
  const defenses = { resistances: defenseList("resistance"), immunities: defenseList("immunity") };
  // One entry per sense, the longest range: Dyp's Elf 60 ft., Drow 120 ft. and an item's 60 ft. are one Darkvision 120.
  const senseBest = new Map();
  for (const m of mods.filter((m) => m.type === "set-base" || m.type === "sense").filter((m) => /vision|sight|tremorsense/.test(m.subType || ""))) {
    const s = { type: m.friendlySubtypeName || m.subType, ft: m.fixedValue ?? m.value };
    if (!senseBest.has(s.type) || (s.ft || 0) > (senseBest.get(s.type).ft || 0)) senseBest.set(s.type, s);
  }
  const senses = [...senseBest.values()];

  // ---- HP, speed, slots ----
  const hpMax = (c.overrideHitPoints || (c.baseHitPoints + mod(abilities.CON) * level + bonus("hit-points-per-level") * level)) + (c.bonusHitPoints || 0);
  const hp = { max: hpMax, base: c.baseHitPoints, removed: c.removedHitPoints || 0, temp: c.temporaryHitPoints || 0, dice: classes.map((k) => ({ die: k.hitDie, n: k.level })) };
  const speed = { walk: ((race.weightSpeeds && race.weightSpeeds.normal && race.weightSpeeds.normal.walk) || 30) + bonus("speed") + bonus("innate-speed-walking") };

  const computed = spellSlots(c.classes);
  const recorded = (c.spellSlots || []).filter((s) => s.available).map((s) => s.available);
  const slots = recorded.length ? recorded : computed.slots;
  const pact = computed.pact;

  // ---- limited-use actions → resources ----
  const actions = [];
  for (const [group, list] of Object.entries(c.actions || {})) {
    for (const a of list || []) {
      const lu = a.limitedUse;
      actions.push({
        name: a.name, group, timing: timingOf(a.activation), componentId: a.componentId,
        limitedUse: lu ? { max: usesMax(lu), reset: RESET[lu.resetType] || "Special" } : null,
      });
    }
  }

  lockedFeatures.sort((a, b) => a.level - b.level);
  const creatures = (c.creatures || []).map((x) => ({ name: x.name || null, type: x.definition.name, groupId: x.groupId, ddbId: x.definition.id }));

  const conc = mods.find((m) => m.type === "advantage" && m.subType === "constitution-saving-throws" && /concentrat/i.test(m.restriction || ""));
  const ddb = {
    characterId: Number(envelope.characterId || c.id),
    exportedAt: envelope.exportedAt,
    identity: {
      name: c.name, level, species: race.fullName, background: background ? background.name : null,
      classLine: classes.map((k) => `${k.name} ${k.level}${k.subclass ? " (" + k.subclass + ")" : ""}`).join(" · "),
      xp: c.currentXp || 0, age: c.age ?? "", height: c.height ?? "", weight: c.weight ?? "", eyes: c.eyes ?? "", hair: c.hair ?? "", skin: c.skin ?? "", gender: c.gender ?? "", faith: c.faith ?? "",
    },
    abilities, prof, classes, hp, speed, saveProf, skills, training, masteries, bonuses, senses, defenses, slots, pact,
    spells: [...spells.values()], items, feats, features, lockedFeatures, creatures,
    background: background ? { key: background.ddbKey } : null,
    species: { key: sp.ddbKey },
    actions, customizations: cv,
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, ...(c.currencies || {}) },
    inspiration: !!c.inspiration,
    concAdvantage: conc ? { componentId: conc.componentId } : null,
  };
  return { definitions, ddb, checks: runChecks(ddb, c) };
}
