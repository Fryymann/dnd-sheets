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

test("class features stop at the character's class level; subclass features are included", () => {
  const feats = toki.definitions.features;
  assert.ok(feats.every((f) => f.props.level <= 14), "a feature above level 14 leaked in");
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
