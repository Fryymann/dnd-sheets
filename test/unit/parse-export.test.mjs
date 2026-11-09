import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseExport } from "../../src/ddb/parse-export.mjs";

const load = (n) => JSON.parse(readFileSync(`tests/fixtures/ddb/${n}.json`, "utf8"));
const toki = parseExport(load("toki-2026-08-13"));
const names = (db) => toki.definitions[db].map((d) => d.name);

test("refuses an export from an unknown source, naming it", () => {
  assert.throws(() => parseExport({ source: "roll20", character: {} }), /roll20/);
});

test("every definition has a DDB key and the raw definition", () => {
  for (const [db, defs] of Object.entries(toki.definitions)) {
    for (const d of defs) {
      assert.ok(d.ddbKey, `${db}: ${d.name} has no ddbKey`);
      assert.equal(typeof d.raw, "object");
      assert.equal(typeof d.legacy, "boolean");
      assert.equal(typeof d.homebrew, "boolean");
    }
  }
});

test("definitions are unique by DDB key within each database", () => {
  for (const [db, defs] of Object.entries(toki.definitions)) {
    const keys = defs.map((d) => d.ddbKey);
    assert.equal(new Set(keys).size, keys.length, db);
  }
});

test("spells: class, class-granted and feat spells all become definitions", () => {
  for (const n of ["Divine Smite", "Spirit Guardians", "Find Steed", "Bless", "Healing Word"]) assert.ok(names("spells").includes(n), n);
  const smite = toki.definitions.spells.find((d) => d.name === "Divine Smite");
  assert.equal(smite.props.level, 1);
  assert.equal(smite.legacy, smite.raw.isLegacy === true);
});

test("the character's spell list references definitions by key", () => {
  const keys = new Set(toki.definitions.spells.map((d) => d.ddbKey));
  assert.ok(toki.ddb.spells.length >= 25);
  for (const s of toki.ddb.spells) assert.ok(keys.has(s.key), s.key);
  assert.ok(toki.ddb.spells.every((s) => typeof s.source === "string" && s.source));
});

test("every inventory entry yields an item definition and a build row", () => {
  assert.equal(toki.ddb.items.length, 21);
  const rations = toki.ddb.items.find((i) => toki.definitions.items.find((d) => d.ddbKey === i.key).name === "Rations (1 day)");
  assert.equal(rations.qty, 10);
  const plate = toki.ddb.items.find((i) => toki.definitions.items.find((d) => d.ddbKey === i.key).name === "Plate, +1");
  assert.equal(plate.equipped, true);
  assert.equal(typeof plate.attuned, "boolean");
});

test("active class features stop at the character's class level; higher ones are definitions and locked; subclass features are included", () => {
  const feats = toki.definitions.features;
  const byKey = new Map(feats.map((d) => [d.ddbKey, d]));
  assert.ok(toki.ddb.features.every((f) => f.level <= 14), "a feature above level 14 is active");
  assert.ok(toki.ddb.lockedFeatures.length > 0 && toki.ddb.lockedFeatures.every((f) => byKey.get(f.key).props.level > 14));
  assert.ok(feats.some((f) => f.props.kind === "Class" && f.name === "Aura of Protection"));
  assert.ok(feats.some((f) => f.props.kind === "Subclass"));
  assert.ok(feats.some((f) => f.props.kind === "Species"));
  for (const f of toki.ddb.features) assert.ok(feats.find((d) => d.ddbKey === f.key), f.key);
});

test("classes, subclass, species, background and feats are captured", () => {
  assert.deepEqual(names("classes"), ["Paladin"]);
  assert.equal(toki.definitions.classes[0].props.hitDie, 10);
  assert.equal(toki.definitions.subclasses[0].name, "Oath of the Crown (SCAG)");
  assert.equal(toki.definitions.subclasses[0].props.classKey, toki.definitions.classes[0].ddbKey);
  assert.deepEqual(names("species"), ["Human"]);
  assert.deepEqual(names("backgrounds"), ["Knight of Solamnia"]);
  assert.equal(toki.definitions.feats.length, 15);
  assert.ok(names("feats").includes("Alert"));
});

test("ability scores include chosen increases (devlog bad field 1)", () => {
  assert.deepEqual(toki.ddb.abilities, { STR: 20, DEX: 18, CON: 16, INT: 10, WIS: 14, CHA: 17 });
});

test("skill proficiencies include chosen ones and expertise (devlog bad field 1)", () => {
  assert.equal(toki.ddb.skills.Perception, 2);
  assert.equal(toki.ddb.skills.Athletics, 1);
  assert.deepEqual([...toki.ddb.saveProf].sort(), ["CHA", "WIS"]);
});

test("spell slots come from the class table, not spellSlots.available (devlog bad field 2)", () => {
  assert.deepEqual(toki.ddb.slots, [4, 3, 3, 1]);
});

test("weapon mastery picks are read from modifiers", () => {
  assert.ok(toki.ddb.masteries.includes("Sap (Longsword)"));
  assert.ok(toki.ddb.masteries.includes("Push (Pike)"));
});

test("identity, level, HP and currency", () => {
  assert.equal(toki.ddb.characterId, 123798538);
  assert.equal(toki.ddb.identity.name, "Toki Ironlung");
  assert.equal(toki.ddb.identity.level, 14);
  assert.deepEqual(toki.ddb.classes.map((k) => [k.name, k.level]), [["Paladin", 14]]);
  assert.equal(toki.ddb.currency.gp, 99690);
  assert.equal(typeof toki.ddb.hp.max, "number");
});

test("two definitions with the same name but different keys stay separate, legacy flagged", () => {
  const env = load("toki-2026-08-13");
  const base = env.character.classSpells[0].spells[0];
  const mk = (key, isLegacy) => ({ ...structuredClone(base), definition: { ...structuredClone(base.definition), name: "Faerie Fire", definitionKey: key, isLegacy } });
  env.character.spells.feat.push(mk("x:1", false), mk("x:2", true));
  const ff = parseExport(env).definitions.spells.filter((d) => d.name === "Faerie Fire");
  assert.deepEqual(ff.map((d) => [d.ddbKey, d.legacy]).sort(), [["x:1", false], ["x:2", true]]);
});

test("the Tythus export (Cleric 7) parses too", () => {
  const t = parseExport(load("tythus-2026-07-25"));
  assert.deepEqual(t.ddb.classes.map((k) => [k.name, k.level]), [["Cleric", 7]]);
  assert.deepEqual(t.ddb.slots, [4, 3, 3, 1]);
});

test("export checks flag the known-bad fields", () => {
  const codes = toki.checks.map((c) => c.code);
  assert.ok(codes.includes("suspect-spellslots"), codes.join(","));
  assert.ok(codes.includes("suspect-prepared"), codes.join(","));
  assert.ok(toki.checks.every((c) => c.field && c.note));
});

test("magic armor whose +N is an armor-class bonus is not flagged; the Dragonlance's hidden +3 is", () => {
  const flagged = toki.checks.filter((c) => c.code === "suspect-magic-bonus").map((c) => c.field);
  assert.ok(!flagged.some((f) => f.includes("Plate, +1")), flagged.join("; "));
  assert.ok(flagged.some((f) => f.includes("Dragonlance")), flagged.join("; "));
});

test("Bob (Fighter 2 / Artificer 3) parses: multiclass levels, the artificer's slots, prototype-checked scores", () => {
  const b = parseExport(load("bob-2026-11-08"));
  assert.deepEqual(b.ddb.classes.map((k) => [k.name, k.level, k.subclass]), [["Fighter", 2, null], ["Artificer", 3, "Cartographer"]]);
  assert.equal(b.ddb.identity.level, 5);
  assert.equal(b.ddb.prof, 3);
  assert.deepEqual(b.ddb.slots, [3]);
  assert.equal(b.ddb.hp.max, 45);
  assert.deepEqual(b.ddb.abilities, { STR: 16, DEX: 13, CON: 13, INT: 18, WIS: 11, CHA: 10 });
  assert.deepEqual(b.ddb.hp.dice, [{ die: 10, n: 2 }, { die: 8, n: 3 }]);
});

test("Pact Magic is read from the Warlock table, not pooled into slots", () => {
  const dyp = parseExport(load("dyp-2026-11-08"));
  assert.deepEqual(dyp.ddb.slots, []);
  assert.deepEqual(dyp.ddb.pact, { count: 2, level: 4 });
  assert.ok(dyp.checks.some((k) => k.code === "suspect-pactmagic"));
  const bjorn = parseExport(load("bjorn-2026-11-08"));
  assert.deepEqual(bjorn.ddb.slots, [4, 3, 3, 3, 2, 1, 1]);
  assert.equal(bjorn.ddb.pact, null);
});

// ---- Task 2: locked features, creatures, per-class spell sources ----
const dypX = parseExport(load("dyp-2026-11-08"));

test("Dyp: features above class level are definitions and locked, not active", () => {
  const defKeys = new Set(dypX.definitions.features.map((d) => d.ddbKey));
  for (const [cls, max] of [["Rogue", 10], ["Warlock", 8]]) {
    assert.ok(dypX.definitions.features.some((d) => d.props.classKey && d.props.level > max && dypX.ddb.lockedFeatures.some((l) => l.key === d.ddbKey && l.unlock.startsWith(cls + " "))), cls);
  }
  assert.ok(dypX.definitions.features.some((d) => d.props.level > 10));
  assert.ok(dypX.definitions.features.some((d) => d.props.level > 8));
  const classOf = {};
  for (const k of dypX.ddb.classes) classOf[k.key] = k;
  for (const f of dypX.ddb.features) {
    const d = dypX.definitions.features.find((x) => x.ddbKey === f.key);
    if (d.props.classKey) assert.ok(f.level <= classOf[d.props.classKey].level, f.key);
  }
  const locked = dypX.ddb.lockedFeatures;
  assert.ok(locked.length > 0);
  for (const l of locked) {
    assert.ok(defKeys.has(l.key));
    const d = dypX.definitions.features.find((x) => x.ddbKey === l.key);
    const k = classOf[d.props.classKey];
    assert.ok(l.level > k.level);
    assert.equal(l.unlock, `${k.name} ${l.level}`);
  }
  assert.deepEqual(locked.map((l) => l.level), locked.map((l) => l.level).slice().sort((a, b) => a - b));
  const active = new Set(dypX.ddb.features.map((f) => f.key));
  for (const l of locked) assert.ok(!active.has(l.key), l.key);
});

test("Dyp: class spells are attributed to the class that owns the granting feature", () => {
  const src = (n) => dypX.ddb.spells.find((s) => dypX.definitions.spells.find((d) => d.ddbKey === s.key).name === n).source;
  for (const n of ["Burning Hands", "Fireball", "Wall of Fire"]) assert.equal(src(n), "Warlock", n);
  // Jump and Alter Self come from Warlock invocation options (option componentId = Eldritch Invocations, a Warlock feature)
  assert.equal(src("Jump"), "Warlock");
  assert.equal(src("Alter Self"), "Warlock");
});

test("Bjorn: creatures come through with name, type, group and DDB id", () => {
  const b = parseExport(load("bjorn-2026-11-08"));
  assert.deepEqual(b.ddb.creatures, [
    { name: "Tom", type: "Goat", groupId: 2, ddbId: 4775823 },
    { name: null, type: "Goat", groupId: 4, ddbId: 4775823 },
  ]);
  assert.deepEqual(dypX.ddb.creatures, []);
});

test("Toki: active feature keys are unchanged from before locked features (hardcoded from dc71fc3)", () => {
  const before = ["class-feature:10292281","class-feature:10292282","class-feature:10292283","class-feature:10292284","class-feature:10292285","class-feature:10292286","class-feature:10292287","class-feature:10292288","class-feature:10292289","class-feature:10292290","class-feature:10292291","class-feature:10292292","class-feature:10292293","class-feature:10292294","class-feature:10292295","class-feature:10292296","class-feature:10292297","class-feature:10292298","class-feature:10292703","class-feature:10292704","class-feature:10292705","racial-trait:13856143","racial-trait:13856144","racial-trait:13856145","racial-trait:13856146","racial-trait:13856147","racial-trait:13856148","racial-trait:13856149","racial-trait:13856150"];
  assert.deepEqual(toki.ddb.features.map((f) => f.key).sort(), before);
});

test("resistance and immunity modifiers become ddb.defenses, with a restriction kept as a note", () => {
  const bjorn = parseExport(load("bjorn-2026-11-08"));
  assert.deepEqual(bjorn.ddb.defenses, { resistances: ["Poison"], immunities: [] });
  const t = parseExport(load("toki-2026-11-08"));
  assert.deepEqual(t.ddb.defenses.immunities, ["Frightened (while in your Aura of Protection)"]);
});

test("a feat spell cast without a slot a limited number of times carries free: {max, reset}; other spells do not", () => {
  const bjorn = parseExport(load("bjorn-2026-11-08"));
  const byName = (n) => bjorn.ddb.spells.find((s) => bjorn.definitions.spells.find((d) => d.ddbKey === s.key).name === n);
  assert.deepEqual(byName("Silvery Barbs").free, { max: 1, reset: "LR" });
  assert.deepEqual(byName("Misty Step").free, { max: 1, reset: "LR" }); // also in his spellbook and listed again with a slot
  assert.ok(!("free" in byName("Chromatic Orb")));
});

test("a later class's modifiers marked availableToMulticlass:false do not apply (Dyp starts as a Rogue: no Warlock saves)", () => {
  const dyp = parseExport(load("dyp-2026-11-08"));
  assert.deepEqual(dyp.ddb.saveProf, ["DEX", "INT"]);
});

test("senses keep one entry per type, the longest range", () => {
  const dyp = parseExport(load("dyp-2026-11-08"));
  const byType = Object.fromEntries(dyp.ddb.senses.map((s) => [s.type, s.ft]));
  assert.equal(dyp.ddb.senses.length, 2);
  assert.equal(byType.Darkvision, 120);
  assert.equal(Object.entries(byType).find(([t]) => /^Devil/.test(t))[1], 120);
});

test("a limited use counted by an ability modifier includes it (Dark One's Own Luck: CHA)", () => {
  const dyp = parseExport(load("dyp-2026-11-08"));
  const luck = dyp.ddb.actions.find((a) => /Own Luck/.test(a.name));
  assert.deepEqual(luck.limitedUse, { max: 5, reset: "LR" });
});

test("each casting class carries its kind and prepared limit, decided by class", () => {
  const caster = (f) => parseExport(load(f)).ddb.classes.map((k) => [k.name, k.caster]);
  assert.deepEqual(caster("bjorn-2026-11-08"), [["Wizard", { kind: "spellbook", preparedMax: 17 }]]);
  assert.deepEqual(caster("toki-2026-11-08"), [["Paladin", { kind: "classList", preparedMax: 12 }]]); // DDB stores it as "known"
  assert.deepEqual(caster("bob-2026-11-08"), [["Fighter", null], ["Artificer", { kind: "classList", preparedMax: 4 }]]);
  assert.deepEqual(caster("dyp-2026-11-08"), [["Rogue", null], ["Warlock", { kind: "chosen", preparedMax: 9 }]]);
});

test("a spell listed twice is prepared if either copy is", () => {
  const bj = parseExport(load("bjorn-2026-11-08"));
  const name = (s) => bj.definitions.spells.find((d) => d.ddbKey === s.key).name;
  assert.equal(bj.ddb.spells.filter((s) => s.prepared).length, 17);
  const misty = bj.ddb.spells.find((s) => name(s) === "Misty Step");
  assert.ok(misty.alwaysPrepared);
});

test("War Caster's advantage on concentration saves is carried with its source", () => {
  assert.deepEqual(parseExport(load("bjorn-2026-11-08")).ddb.concAdvantage, { componentId: 1789209 });
  assert.equal(parseExport(load("bob-2026-11-08")).ddb.concAdvantage, null);
});
