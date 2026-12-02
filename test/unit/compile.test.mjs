import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compile } from "../../src/compile/compile.mjs";
import { entryKey } from "../../src/compile/keys.mjs";
import { parseExport } from "dnd-core";
import { planMigration, buildIndex } from "../../src/import/migrate.mjs";
import { validate } from "../../src/schema/validate.mjs";
import { rowsFrom } from "./rows-fixture.mjs";

const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const parsed = parseExport(json("tests/fixtures/ddb/toki-2026-08-13.json"));
const proto = json("tests/fixtures/toki/build.json");
const pairs = (db) => parsed.definitions[db].map((d) => [d.name, d.ddbKey]);
const plan = planMigration(proto, buildIndex({ spells: pairs("spells"), features: pairs("features"), feats: pairs("feats"), items: pairs("items") }),
  { ddb: parsed.ddb, extras: json("tests/fixtures/toki/extras.json") });
const rows = rowsFrom(parsed.definitions, plan.defaults);
const custom = () => ({ overrides: structuredClone(plan.overrides), extraEntries: structuredClone(plan.extraEntries), fixes: structuredClone(plan.fixes), modules: structuredClone(plan.modules), notes: {} });
const character = { slug: "toki", notion: { character: "18bfe8ecae8f80b0a027f3d1e05bd66f" } };
const now = new Date("2026-11-07T12:00:00Z");
const run = (c = custom()) => compile({ build: { schema: "character-build/1", ddb: parsed.ddb, custom: c }, rows, character, now });
const entry = (sd, key) => sd.entries.find((e) => e.key === key);

test("Toki compiles to valid sheet-data/1", () => {
  const sd = run();
  const v = validate("sheet-data/1", sd);
  assert.deepEqual(v, { ok: true }, v.errors && v.errors.slice(0, 5).join("\n"));
  assert.equal(sd.slug, "toki");
  assert.equal(sd.compiledAt, now.toISOString());
});

test("a spell takes its row default intent and planner hints", () => {
  const bless = entry(run(), "spell:bless");
  assert.deepEqual(bless.intent, proto.spells.find((s) => s.name === "Bless").intent);
  assert.equal(bless.timing, "Action");
  assert.equal(bless.spell.lvl, 1);
  assert.ok(bless.rules.text.length > 20);
});

test("intentAdd appends and marks the field overridden; intent replaces", () => {
  const c1 = custom(); c1.overrides["spell:bless"] = { intentAdd: ["Control"] };
  const a = entry(run(c1), "spell:bless");
  assert.deepEqual(a.intent, [...proto.spells.find((s) => s.name === "Bless").intent, "Control"]);
  assert.deepEqual(a.overridden, ["intent"]);
  const c2 = custom(); c2.overrides["spell:bless"] = { intent: ["Utility"] };
  assert.deepEqual(entry(run(c2), "spell:bless").intent, ["Utility"]);
});

test("fixes set compiled values by path", () => {
  const sd = run();
  assert.equal(sd.hp.max, 221);
  assert.deepEqual(sd.resources.map((r) => r.id), proto.resources.map((r) => r.id));
});

test("an override for a key that doesn't exist becomes a warning", () => {
  const c = custom(); c.overrides["spell:wish"] = { intentAdd: ["Buff"] };
  const w = run(c).warnings.filter((x) => x.code === "orphaned-override");
  assert.deepEqual(w.map((x) => x.key), ["spell:wish"]);
});

test("every play step that resolved on the prototype still resolves (override keys keep prototype names)", () => {
  const keys = new Set(run().entries.map((e) => e.key));
  const slugk = (p, n) => p + ":" + n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const protoKeys = new Set([...proto.attacks.map((a) => slugk("atk", a.name)), ...proto.actions.map((a) => slugk("act", a.name)), ...proto.spells.map((s) => slugk("spell", s.name))]);
  const steps = json("tests/fixtures/toki/plays.json").plays.flatMap((p) => p.steps.map((s) => s.k)).filter((k) => !/^(uni|sep):/.test(k));
  const broken = steps.filter((k) => protoKeys.has(k) && !keys.has(k));
  assert.deepEqual([...new Set(broken)], []);
  // Toki's plays no longer carry the two steps that were missing on the prototype (Inspired Strike, War Caster).
  assert.deepEqual([...new Set(steps.filter((k) => !protoKeys.has(k)))].sort(), []);
});

test("attacks come through with their prototype fields; legacy spells are flagged", () => {
  const sd = run();
  const lance = entry(sd, "atk:dragonlance");
  assert.equal(lance.kind, "attack");
  assert.equal(lance.timing, "Attack");
  assert.ok(lance.attack.vsDragon);
  assert.ok(sd.entries.every((e) => typeof e.legacy === "boolean"));
});

test("modules from custom are passed through", () => {
  const sd = run();
  assert.ok(sd.modules.mounts.config.extras.length);
  assert.ok(sd.modules["dragon-rider"]);
});

test("entry keys are unique", () => {
  const keys = run().entries.map((e) => e.key);
  const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
  assert.deepEqual(dup, []);
});

test("a fix whose DDB value has changed since it was made warns (stale-fix) and still applies", () => {
  const c = custom();
  c.fixes = c.fixes.filter((f) => f.path !== "hp.max").concat([{ path: "hp.max", value: 221, ddbWas: parsed.ddb.hp.max, why: "checked" }]);
  assert.equal(run(c).warnings.filter((w) => w.code === "stale-fix").length, 0);
  const c2 = structuredClone(c);
  c2.fixes.find((f) => f.path === "hp.max").ddbWas = parsed.ddb.hp.max - 10;
  const sd = run(c2);
  assert.equal(sd.hp.max, 221);
  assert.deepEqual(sd.warnings.filter((w) => w.code === "stale-fix").map((w) => w.key), ["hp.max"]);
});

test("two entries with one key: the hand-made one is kept and a duplicate-key warning names it", () => {
  const c = custom();
  c.extraEntries.push({ key: "spell:bless", kind: "spell", name: "Bless", timing: "Bonus Action", intent: ["Buff"], src: "Homebrew", spell: { lvl: 1 } });
  const sd = run(c);
  const bless = sd.entries.filter((e) => e.key === "spell:bless");
  assert.equal(bless.length, 1);
  assert.equal(bless[0].timing, "Bonus Action");
  assert.deepEqual(sd.warnings.filter((w) => w.code === "duplicate-key").map((w) => w.key), ["spell:bless"]);
});

test("an override on a locked feature is kept without a warning; one on an unknown key still warns; locked features are not entries", () => {
  assert.ok(parsed.ddb.lockedFeatures.some((l) => l.key === "class-feature:10292706")); // Unyielding Spirit, Paladin 15
  const c = custom(); c.overrides["feat:unyielding-spirit"] = { intentAdd: ["Protect"] }; c.overrides["feat:no-such-thing"] = { intentAdd: ["Buff"] };
  const sd = run(c);
  const w = sd.warnings.filter((x) => x.code === "orphaned-override").map((x) => x.key);
  assert.ok(!w.includes("feat:unyielding-spirit"));
  assert.ok(w.includes("feat:no-such-thing"));
  assert.ok(!sd.entries.some((e) => e.key === "feat:unyielding-spirit" || e.key === "act:unyielding-spirit"));
});

const runDdb = (ddb) => compile({ build: { schema: "character-build/1", ddb, custom: custom() }, rows, character, now });

test("pact slots: ddb.pact becomes spellcasting.pact; no pact means no key", () => {
  const sd = runDdb({ ...parsed.ddb, pact: { count: 2, level: 4 } });
  assert.deepEqual(sd.spellcasting.pact, { count: 2, level: 4 });
  assert.deepEqual(validate("sheet-data/1", sd), { ok: true });
  const none = runDdb({ ...parsed.ddb, pact: null });
  assert.ok(!("pact" in none.spellcasting));
  assert.deepEqual(none.spellcasting.slots, sd.spellcasting.slots); // regular slots don't depend on pact
});

test("locked features become locked: [{key, name, unlock, level}], sorted by level then name", () => {
  const key = "class-feature:10292706";
  const one = runDdb({ ...parsed.ddb, lockedFeatures: [{ key, level: 15, unlock: "Paladin 15" }] });
  assert.deepEqual(one.locked, [{ key, name: rows[key].name, unlock: "Paladin 15", level: 15 }]);
  assert.deepEqual(validate("sheet-data/1", one), { ok: true });
  const all = run();
  assert.ok(all.locked.length > 1);
  const order = all.locked.map((l) => [l.level, l.name]);
  assert.deepEqual(order, [...order].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)));
  assert.deepEqual(runDdb({ ...parsed.ddb, lockedFeatures: [] }).locked, []);
  assert.deepEqual(runDdb({ ...parsed.ddb, lockedFeatures: undefined }).locked, []);
});

test("locked features never appear in entries or features", () => {
  const key = "class-feature:10292706";
  const withLocked = runDdb(parsed.ddb);
  const without = runDdb({ ...parsed.ddb, lockedFeatures: [] });
  assert.ok(withLocked.locked.some((l) => l.key === key));
  const lockedKeys = new Set(withLocked.locked.map((l) => l.key));
  assert.ok(!withLocked.entries.some((e) => lockedKeys.has(e.ddbKey)));
  assert.deepEqual(withLocked.entries, without.entries);
  assert.deepEqual(withLocked.features, without.features);
});

test("ddb.defenses become defenses; an older ddb without them compiles to empty lists; a fix still wins", () => {
  const noFixes = () => ({ ...custom(), fixes: [] });
  const runNoFixes = (ddb) => compile({ build: { schema: "character-build/1", ddb, custom: noFixes() }, rows, character, now });
  const sd = runNoFixes({ ...parsed.ddb, defenses: { resistances: ["Poison"], immunities: ["Charmed"] } });
  assert.deepEqual(sd.defenses, { resistances: ["Poison"], immunities: ["Charmed"] });
  assert.deepEqual(runNoFixes({ ...parsed.ddb, defenses: undefined }).defenses, { resistances: [], immunities: [] });
  assert.deepEqual(runDdb({ ...parsed.ddb, defenses: { resistances: ["Poison"], immunities: [] } }).defenses, proto.defenses); // Toki's carried fix
});

test("spell attack and save DC bonuses: generic ones and the character's own class count, another class's do not", () => {
  const bonuses = [...parsed.ddb.bonuses,
    { subType: "spell-attacks", value: 1 }, { subType: "paladin-spell-attacks", value: 1 }, { subType: "paladin-spell-save-dc", value: 1 },
    { subType: "sorcerer-spell-attacks", value: 1 }, { subType: "sorcerer-spell-save-dc", value: 1 }];
  const sd = runDdb({ ...parsed.ddb, bonuses });
  assert.equal(sd.spellcasting.attackBonus, 2);
  assert.equal(sd.spellcasting.dcBonus, 1);
  assert.deepEqual(validate("sheet-data/1", sd), { ok: true });
  const none = run();
  assert.ok(!("attackBonus" in none.spellcasting) && !("dcBonus" in none.spellcasting));
});

test("a free-cast spell gets a resource and spell.free; an override's own free is kept; a resources fix does not drop it", () => {
  const key = parsed.ddb.spells[0].key;
  const name = rows[key].name;
  const id = `${entryKey("spell", name).slice("spell:".length)}-free`;
  const ddb = { ...parsed.ddb, spells: parsed.ddb.spells.map((s, i) => (i ? s : { ...s, free: { max: 1, reset: "LR" } })) };
  const sd = runDdb(ddb); // Toki's custom replaces resources with a fix
  assert.deepEqual(sd.resources.find((r) => r.id === id), { id, name: `Free ${name}`, max: 1, reset: "LR" });
  assert.equal(sd.entries.find((e) => e.ddbKey === key).spell.free, id);
  assert.deepEqual(validate("sheet-data/1", sd), { ok: true });
  const c = custom(); c.overrides[entryKey("spell", name)] = { spell: { free: "my-pool" } };
  const own = compile({ build: { schema: "character-build/1", ddb, custom: c }, rows, character, now });
  assert.equal(own.entries.find((e) => e.ddbKey === key).spell.free, "my-pool");
  assert.ok(!own.resources.some((r) => r.id === id));
  assert.deepEqual(run().resources, runDdb(parsed.ddb).resources); // no free spells, nothing added
});

test("a saving-throws bonus becomes a saveBonuses entry named by its item; a fix still wins", () => {
  const t = parseExport(json("tests/fixtures/ddb/toki-2026-11-08.json"));
  const cloak = t.ddb.bonuses.find((b) => b.subType === "saving-throws");
  const ddb = { ...parsed.ddb, scaledBonuses: [], bonuses: [...parsed.ddb.bonuses.filter((b) => b.subType !== "saving-throws"), cloak], items: t.ddb.items };
  const tRows = { ...rows, ...rowsFrom(t.definitions, {}) };
  const c = { ...custom(), fixes: [] };
  const sd = compile({ build: { schema: "character-build/1", ddb, custom: c }, rows: tRows, character, now });
  assert.deepEqual(sd.saveBonuses, [{ src: "Cloak of Protection", v: 1 }]);
  assert.deepEqual(validate("sheet-data/1", sd), { ok: true });
});

test("numberless bonuses (Aura of Protection, Alert) are NOT added to a sheet's saves and initiative until Ian approves it", () => {
  const t = parseExport(json("tests/fixtures/ddb/toki-2026-11-08.json"));
  const sd = compile({ build: { schema: "character-build/1", ddb: t.ddb, custom: { ...custom(), fixes: [] } }, rows: rowsFrom(t.definitions, {}), character, now });
  assert.ok(t.ddb.scaledBonuses.some((b) => b.subType === "saving-throws"), "the export has the Aura");
  assert.ok(!sd.saveBonuses.some((b) => b.src === "Aura of Protection"));
  const b = parseExport(json("tests/fixtures/ddb/bob-2026-11-08.json"));
  const bd = compile({ build: { schema: "character-build/1", ddb: b.ddb, custom: { ...custom(), fixes: [] } }, rows: rowsFrom(b.definitions, {}), character, now });
  assert.deepEqual(bd.initiative, []);
  assert.deepEqual(validate("sheet-data/1", bd), { ok: true });
});

test("senses compile to the sheet's {name, ft} shape", () => {
  const c = { ...custom(), fixes: [] };
  const ddb = { ...parsed.ddb, senses: [{ type: "Darkvision", ft: 120 }, { type: "Devil’s Sight", ft: 120 }] };
  const sd = compile({ build: { schema: "character-build/1", ddb, custom: c }, rows, character, now });
  assert.deepEqual(sd.senses, [{ name: "Darkvision", ft: 120 }, { name: "Devil’s Sight", ft: 120 }]);
});

test("a spell row with no Default Intent gets one from DDB's tags and damage; a row's own Default Intent wins", () => {
  const bj = parseExport(json("tests/fixtures/ddb/bjorn-2026-11-08.json"));
  const bRows = rowsFrom(bj.definitions, {});
  const run2 = (r) => compile({ build: { schema: "character-build/1", ddb: bj.ddb, custom: { overrides: {}, extraEntries: [], fixes: [], modules: {}, notes: {} } }, rows: r, character: { slug: "bjorn", notion: { character: "x" } }, now });
  const sd = run2(bRows);
  const intentOf = (name) => sd.entries.find((e) => e.name === name).intent;
  assert.ok(intentOf("Fireball").includes("Damage"));
  assert.ok(intentOf("Shield").includes("Protect"));
  assert.ok(intentOf("Mage Hand").includes("Utility"));
  assert.ok(intentOf("Misty Step").includes("Move"));
  for (const e of sd.entries) for (const i of e.intent) assert.ok(["Damage", "Control", "Buff", "Debuff", "Protect", "Heal", "Move", "Reveal", "Utility"].includes(i), `${e.name}: ${i}`);
  const fbKey = sd.entries.find((e) => e.name === "Fireball").ddbKey;
  const own = run2({ ...bRows, [fbKey]: { ...bRows[fbKey], defaultIntent: ["Control"] } });
  assert.deepEqual(own.entries.find((e) => e.name === "Fireball").intent, ["Control"]);
});

const entryByName = (sd, name) => sd.entries.find((e) => e.name === name);

test("Bjorn's spells carry DDB's attack, save and dice; prepared follows DDB's flags", () => {
  const bj = parseExport(json("tests/fixtures/ddb/bjorn-2026-11-08.json"));
  const sd = compile({ build: { schema: "character-build/1", ddb: bj.ddb, custom: { overrides: {}, extraEntries: [], fixes: [], modules: {}, notes: {} } }, rows: rowsFrom(bj.definitions, {}), character: { slug: "bjorn", notion: { character: "x" } }, now });
  const fb = entryByName(sd, "Fireball").spell;
  assert.equal(fb.save, "DEX"); assert.deepEqual(fb.dice, { base: "8d6", per: "1d6", type: "fire" });
  assert.equal(fb.prepared, true);
  assert.equal(entryByName(sd, "Web").spell.prepared, false);
  assert.equal(entryByName(sd, "Prestidigitation").spell.prepared, true); // cantrip
  assert.equal(entryByName(sd, "Silvery Barbs").spell.prepared, true);    // always prepared
  assert.deepEqual(sd.spellcasting.casters, [{ class: "Wizard", kind: "spellbook", preparedMax: 17, ability: "INT", dcBonus: 1, attackBonus: 2 }]);
  assert.equal(sd.concAdvantage, "War Caster");
});
test("a character with no prepared flags keeps every spell prepared (Toki)", () => {
  assert.ok(run().entries.filter((e) => e.kind === "spell").every((e) => e.spell.prepared === true));
});
test("a row's Sheet defaults spell block keeps every field it sets", () => {
  const sd = run();
  for (const e of sd.entries.filter((x) => x.kind === "spell" && x.ddbKey)) { // extra entries have no row
    const own = (rows[e.ddbKey].sheetDefaults || {}).spell || {};
    for (const [k, v] of Object.entries(own)) assert.deepEqual(e.spell[k], v, `${e.name}.${k}`);
  }
});

const blankCustom = () => ({ overrides: {}, extraEntries: [], fixes: [], modules: {}, notes: {} });
const compileOther = (p, r = rowsFrom(p.definitions, {}), ddb = p.ddb, c = blankCustom()) => compile({ build: { schema: "character-build/1", ddb, custom: c }, rows: r, character: { slug: "other", notion: { character: "x" } }, now });

test("an attack spell carries attack: true from DDB", () => {
  const bj = parseExport(json("tests/fixtures/ddb/bjorn-2026-11-08.json"));
  const sd = compileOther(bj);
  assert.equal(entryByName(sd, "Ray of Frost").spell.attack, true);
  assert.equal(entryByName(sd, "Chromatic Orb").spell.attack, true);
  assert.equal(entryByName(sd, "Fireball").spell.attack, undefined);
});

test("a row's Sheet defaults dice or parts replace both of DDB's derived dice and parts", () => {
  const bj = parseExport(json("tests/fixtures/ddb/bjorn-2026-11-08.json"));
  const r = rowsFrom(bj.definitions, {});
  const keyOf = (name) => bj.definitions.spells.find((d) => d.name === name).ddbKey;
  assert.ok(entryByName(compileOther(bj, r), "Ice Storm").spell.parts); // DDB derives parts
  const dice = { base: "2d10", per: "1d10", type: "bludgeoning" };
  const parts = [{ base: "8d6", per: "1d6", type: "fire" }, { base: "1d6", type: "radiant" }];
  const own = { ...r,
    [keyOf("Ice Storm")]: { ...r[keyOf("Ice Storm")], sheetDefaults: { spell: { dice } } },
    [keyOf("Fireball")]: { ...r[keyOf("Fireball")], sheetDefaults: { spell: { parts } } } };
  const sd = compileOther(bj, own);
  const ice = entryByName(sd, "Ice Storm").spell, fb = entryByName(sd, "Fireball").spell;
  assert.deepEqual(ice.dice, dice); assert.equal(ice.parts, undefined);
  assert.equal(ice.save, "DEX"); // other derived fields stay
  assert.deepEqual(fb.parts, parts); assert.equal(fb.dice, undefined);
});

test("a chosen-kind caster has every class spell prepared", () => {
  const dy = parseExport(json("tests/fixtures/ddb/dyp-2026-11-08.json"));
  const nameOf = (s) => dy.definitions.spells.find((d) => d.ddbKey === s.key).name;
  // Flag one item spell, so "no flags at all" does not make everything prepared.
  const ddb = { ...dy.ddb, spells: dy.ddb.spells.map((s) => (nameOf(s) === "Web" ? { ...s, prepared: true } : s)) };
  const sd = compileOther(dy, undefined, ddb);
  const warlock = sd.entries.filter((e) => e.kind === "spell" && e.src === "Warlock");
  assert.ok(warlock.length > 5);
  for (const e of warlock) assert.equal(e.spell.prepared, true, e.name);
  assert.equal(entryByName(sd, "Fabricate").spell.prepared, true); // unflagged item spell: not a class spell
});

test("an extra-entry spell is prepared unless its block says otherwise", () => {
  const c = custom();
  c.extraEntries = [...c.extraEntries,
    { kind: "spell", name: "Test Spell A", timing: "Action", spell: { lvl: 1 } },
    { kind: "spell", name: "Test Spell B", timing: "Action", spell: { lvl: 1, prepared: false } }];
  const sd = run(c);
  assert.equal(entryByName(sd, "Test Spell A").spell.prepared, true);
  assert.equal(entryByName(sd, "Test Spell B").spell.prepared, false);
});

test("concAdvantage is absent when the export has no concentration advantage", () => {
  assert.equal(parsed.ddb.concAdvantage, null);
  assert.ok(!("concAdvantage" in run()));
  const bob = parseExport(json("tests/fixtures/ddb/bob-2026-11-08.json"));
  assert.equal(bob.ddb.concAdvantage, null);
  assert.ok(!("concAdvantage" in compileOther(bob)));
});

test("a spell from an item, species, feat or background is prepared whatever DDB's flags say", () => {
  const bj = parseExport(json("tests/fixtures/ddb/bjorn-2026-11-08.json"));
  const nameOf = (s) => bj.definitions.spells.find((d) => d.ddbKey === s.key).name;
  assert.ok(bj.ddb.spells.some((s) => s.prepared)); // Bjorn's export has flags
  const ddb = { ...bj.ddb, spells: bj.ddb.spells.map((s) => (nameOf(s) === "Web" ? { ...s, source: "Item", prepared: false, alwaysPrepared: false } : s)) };
  const sd = compileOther(bj, undefined, ddb);
  assert.equal(entryByName(sd, "Web").spell.prepared, true);
  assert.equal(entryByName(sd, "Grease").spell.prepared, false); // an unflagged Wizard spell still is not
});

test("an unflagged free-cast class spell is prepared", () => {
  const bj = parseExport(json("tests/fixtures/ddb/bjorn-2026-11-08.json"));
  const nameOf = (s) => bj.definitions.spells.find((d) => d.ddbKey === s.key).name;
  const ddb = { ...bj.ddb, spells: bj.ddb.spells.map((s) => (nameOf(s) === "Grease" ? { ...s, free: { max: 1, reset: "LR" } } : s)) };
  const g = bj.ddb.spells.find((s) => nameOf(s) === "Grease");
  assert.equal(g.source, "Wizard"); assert.equal(g.prepared, false); assert.equal(g.alwaysPrepared, false);
  assert.equal(entryByName(compileOther(bj, undefined, ddb), "Grease").spell.prepared, true);
});
