import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planMigration, mergeDefaults, buildIndex } from "../../src/import/migrate.mjs";

const bob = JSON.parse(readFileSync("tests/fixtures/bob/build.json", "utf8"));
const tokiProto = JSON.parse(readFileSync("tests/fixtures/toki/build.json", "utf8"));
const tokiExtras = JSON.parse(readFileSync("tests/fixtures/toki/extras.json", "utf8"));

// Bob has no DDB import yet: a hand-made index stands in for his game-data rows.
const bobIndex = buildIndex({
  spells: [["Faerie Fire", "ff:1"], ["Jump", "jump:1"], ["Guiding Bolt", "gb:1"], ["Healing Word", "hw:1"], ["Cure Wounds", "cw:1"], ["Booming Blade", "bb:1"]],
  features: [["Second Wind", "sw:1"], ["Action Surge", "as:1"], ["Adventurer's Atlas", "atlas:1"], ["Weapon Mastery", "wm:1"]],
  feats: [["Alert", "alert:1"]],
  items: [],
});
const plan = planMigration(bob, bobIndex);

test("a matched spell's generic tags and planner hints become the row default", () => {
  const d = plan.defaults["ff:1"];
  assert.equal(d.timing, "Action");
  assert.deepEqual(d.intent, ["Buff", "Reveal"]);
  assert.equal(d.sheetDefaults.planner.grantsAdv, true);
  assert.equal(d.sheetDefaults.planner.advNote, "Attacks against outlined targets have Advantage");
  assert.equal(d.sheetDefaults.spell.save, "DEX");
});

test("character-specific parts of a matched spell become an override", () => {
  assert.equal(plan.overrides["spell:faerie-fire"].spell.free, "ff-free");
  assert.equal(plan.overrides["spell:faerie-fire"].src, "Cartographer");
});

test("a matched action: generic default on the row, its resource and dice on the character", () => {
  assert.deepEqual(plan.defaults["sw:1"].intent, ["Heal"]);
  assert.equal(plan.defaults["sw:1"].timing, "Bonus Action");
  assert.equal(plan.overrides["act:second-wind"].action.res, "second-wind");
  assert.equal(plan.overrides["act:second-wind"].action.dice, "1d10+2");
  assert.equal(plan.defaults["as:1"].sheetDefaults.planner.grantsAction, true);
});

test("an action with no DDB match goes to extraEntries with its prototype key", () => {
  const pj = plan.extraEntries.find((e) => e.name === "Portal Jump");
  assert.ok(pj);
  assert.equal(pj.key, "act:portal-jump");
  assert.equal(pj.kind, "action");
  assert.equal(pj.action.moveFt, "half");
});

test("attacks are carried whole as extra entries", () => {
  const bb = plan.extraEntries.find((e) => e.key === "atk:booming-blade");
  assert.equal(bb.kind, "attack");
  assert.equal(bb.attack.castAction, true);
  assert.equal(bb.attack.item, "Blackrazor");
});

test("Bob's atlas and tinker blocks become module config", () => {
  assert.equal(plan.modules.atlas.config.max, 5);
  assert.equal(plan.modules.tinker.config.res, "tinker");
});

test("a spell with no DDB match is listed as unmatched and kept as an extra entry", () => {
  assert.ok(plan.unmatched.includes("Friends"), plan.unmatched.join(","));
  assert.ok(plan.extraEntries.find((e) => e.key === "spell:friends"));
});

test("sheet-only blocks (resources, effects, AC, initiative) are carried as fixes", () => {
  const paths = plan.fixes.map((f) => f.path);
  for (const p of ["resources", "effects", "ac", "initiative"]) assert.ok(paths.includes(p), p);
  assert.ok(plan.fixes.every((f) => f.why));
});

test("a passive feature with intent becomes a Passive default", () => {
  assert.equal(plan.defaults["atlas:1"].timing, "Passive");
  assert.deepEqual(plan.defaults["atlas:1"].intent, ["Buff", "Reveal"]);
});

test("a matched entry whose DDB name gives a different key keeps the prototype key", () => {
  const idx = buildIndex({ spells: [], features: [["Paladin's Smite", "ps:1"]], feats: [], items: [] });
  const p = planMigration({ ...bob, actions: [{ name: "Paladin's Smite (Divine Smite)", time: "Bonus Action", intent: ["Damage"], desc: "x" }], spells: [], attacks: [], features: [] }, idx);
  assert.equal(p.overrides["act:paladin-s-smite"].key, "act:paladin-s-smite-divine-smite");
});

test("when two characters tag a shared entry differently, the row keeps the common part and each gets an override", () => {
  const a = planMigration({ ...bob, spells: [{ name: "Healing Word", lvl: 1, time: "Bonus Action", intent: ["Heal"] }] }, bobIndex);
  const b = planMigration({ ...bob, spells: [{ name: "Healing Word", lvl: 1, time: "Bonus Action", intent: ["Heal", "Protect"] }] }, bobIndex);
  const { defaults, overrides } = mergeDefaults([{ slug: "a", plan: a }, { slug: "b", plan: b }]);
  assert.deepEqual(defaults["hw:1"].intent, ["Heal"]);
  assert.equal(overrides.a["spell:healing-word"] && overrides.a["spell:healing-word"].intent, undefined);
  assert.deepEqual(overrides.b["spell:healing-word"].intent, ["Heal", "Protect"]);
});

test("Toki: values that differ from the DDB import become fixes with the DDB value in the reason", () => {
  const ddb = { abilities: { STR: 20, DEX: 18, CON: 16, INT: 10, WIS: 14, CHA: 17 }, prof: 5, hp: { max: 206 }, speed: { walk: 30 }, skills: {}, saveProf: ["WIS", "CHA"], slots: [4, 3, 3, 1] };
  const idx = buildIndex({ spells: [], features: [], feats: [], items: [] });
  const p = planMigration(tokiProto, idx, { ddb, extras: tokiExtras });
  const hp = p.fixes.find((f) => f.path === "hp.max");
  assert.equal(hp.value, 221);
  assert.match(hp.why, /206/);
  assert.equal(p.fixes.find((f) => f.path === "abilities"), undefined, "abilities match, so no fix");
  assert.ok(p.modules.mounts.config.extras.length >= 1);
  assert.ok(p.modules["dragon-rider"]);
});

test("values equal apart from key order are not fixes", () => {
  const ddb = { abilities: { CHA: 17, WIS: 14, INT: 10, CON: 16, DEX: 18, STR: 20 }, prof: 5, hp: { max: 221 }, speed: Object.fromEntries(Object.entries(tokiProto.speed).reverse()),
    skills: { Athletics: 1, Intimidation: 1, Perception: 2, Persuasion: 1, Survival: 1 }, saveProf: ["CHA", "WIS"], slots: [4, 3, 3, 2] };
  const p = planMigration(tokiProto, buildIndex({ spells: [], features: [], feats: [], items: [] }), { ddb });
  const derived = p.fixes.filter((f) => !/^Carried/.test(f.why)).map((f) => f.path);
  assert.deepEqual(derived, []);
});

test("other speeds (climb, fly) count: a prototype climb speed DDB lacks becomes a fix", () => {
  const ddb = { abilities: tokiProto.abilities, prof: tokiProto.prof, hp: { max: tokiProto.hp.max }, speed: { walk: 30 }, skills: tokiProto.skills, saveProf: tokiProto.saveProf, slots: tokiProto.spellcasting.slots };
  const p = planMigration(tokiProto, buildIndex({ spells: [], features: [], feats: [], items: [] }), { ddb });
  assert.ok(tokiProto.speed.climb, "fixture has a climb speed");
  assert.deepEqual(p.fixes.find((f) => f.path === "speed").value, tokiProto.speed);
});

test("a derived fix records the DDB value it was checked against", () => {
  const ddb = { abilities: tokiProto.abilities, prof: 5, hp: { max: 206 }, speed: tokiProto.speed, skills: tokiProto.skills, saveProf: tokiProto.saveProf, slots: tokiProto.spellcasting.slots };
  const p = planMigration(tokiProto, buildIndex({ spells: [], features: [], feats: [], items: [] }), { ddb });
  assert.equal(p.fixes.find((f) => f.path === "hp.max").ddbWas, 206);
});
