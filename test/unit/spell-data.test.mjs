import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spellFromDdb } from "../../src/compile/spell-data.mjs";

const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const defsOf = (ch) => [
  ...(ch.classSpells || []).flatMap((c) => c.spells || []),
  ...Object.values(ch.spells || {}).flatMap((g) => (Array.isArray(g) ? g : [])),
].map((s) => s.definition).filter(Boolean);
const find = (ch, name) => {
  const d = defsOf(ch).find((x) => x.name === name);
  assert.ok(d, `definition not found: ${name}`);
  return d;
};
const bjorn = json("tests/fixtures/ddb/bjorn-2026-11-08.json");
const bob = json("tests/fixtures/ddb/bob-2026-11-08.json");
const root = (j) => j.character;
const def = (name) => find(root(bjorn), name);
const bobDef = (name) => find(root(bob), name);

const opts = { level: 13, ability: "INT" };
test("Fireball: DEX save, 8d6 fire, +1d6 per slot level, no duration", () => {
  assert.deepEqual(spellFromDdb(def("Fireball"), opts), { save: "DEX", dice: { base: "8d6", per: "1d6", type: "fire" } });
});
test("Ray of Frost: attack roll, cantrip dice at character level 13, no per", () => {
  assert.deepEqual(spellFromDdb(def("Ray of Frost"), opts), { attack: true, dice: { base: "3d8", type: "cold", onHit: true } });
});
test("Chromatic Orb: one formula, pick a type", () => {
  const s = spellFromDdb(def("Chromatic Orb"), opts);
  assert.deepEqual(s.dice, { base: "3d8", per: "1d8", type: "acid", types: ["acid", "cold", "fire", "lightning", "poison", "thunder"], onHit: true });
});
test("Ice Storm and Ice Knife: separate parts, never summed", () => {
  assert.deepEqual(spellFromDdb(def("Ice Storm"), opts).parts, [{ base: "2d10", per: "1d10", type: "bludgeoning" }, { base: "4d6", type: "cold" }]);
  const knife = spellFromDdb(def("Ice Knife"), opts);
  assert.deepEqual(knife.parts, [{ base: "1d10", type: "piercing" }, { base: "2d6", per: "1d6", type: "cold" }]);
  assert.ok(!("dice" in knife));
  assert.equal(knife.attack, true); assert.equal(knife.save, "DEX");
});
test("Magic Missile keeps its +1 as flat; Cure Wounds heals with the spellcasting modifier", () => {
  assert.deepEqual(spellFromDdb(def("Magic Missile"), opts).dice, { base: "1d4", flat: 1, type: "force" });
  assert.deepEqual(spellFromDdb(bobDef("Cure Wounds"), { level: 5, ability: "INT" }).dice, { base: "2d8", per: "2d8", mod: "INT", type: "healing", kind: "heal" });
});
test("durations: Mage Armor 8 hours, Shield 1 round, Fog Cloud 1 hour", () => {
  assert.deepEqual(spellFromDdb(def("Mage Armor"), opts).duration, { text: "8 hours", rounds: 4800 });
  assert.deepEqual(spellFromDdb(def("Shield"), opts).duration, { text: "1 round", rounds: 1 });
  assert.deepEqual(spellFromDdb(def("Fog Cloud"), opts).duration, { text: "1 hour", rounds: 600 });
});
