import { test } from "node:test";
import assert from "node:assert/strict";
import { validate } from "../../src/schema/validate.mjs";

export const minimalSheetData = () => ({
  schema: "sheet-data/1", compiledAt: "2026-11-07T00:00:00Z", characterId: "abc", slug: "bob",
  identity: { name: "Bob", level: 5 }, abilities: { STR: 16, DEX: 13, CON: 13, INT: 18, WIS: 11, CHA: 10 }, prof: 3,
  saveProf: ["STR", "CON"], skills: {}, ac: { base: 17, parts: [] }, initiative: [], speed: { walk: 30 },
  hp: { max: 45, dice: [{ die: 10, n: 2 }] }, spellcasting: { ability: "INT", slots: [3] }, resources: [], effects: [],
  currency: { cp: 0, sp: 0, ep: 0, gp: 54, pp: 0 }, inventory: [], features: [], modules: {}, warnings: [],
  entries: [{ key: "spell:faerie-fire", kind: "spell", name: "Faerie Fire", timing: "Action", intent: ["Buff", "Reveal"],
    planner: { grantsAdv: true }, src: "Cartographer", rules: { meta: "1st-level", text: "…" }, legacy: false,
    ddbKey: "1:2", overridden: [], spell: { lvl: 1, range: "60 ft" } }],
});

test("a minimal sheet-data/1 is valid", () => {
  assert.deepEqual(validate("sheet-data/1", minimalSheetData()), { ok: true });
});

test("missing schema fails", () => {
  const v = minimalSheetData(); delete v.schema;
  assert.equal(validate("sheet-data/1", v).ok, false);
});

test("an intent outside the vocabulary fails, naming the value", () => {
  const v = minimalSheetData(); v.entries[0].intent = ["Nuke"];
  const r = validate("sheet-data/1", v);
  assert.equal(r.ok, false);
  assert.ok(r.errors.join(" ").includes("intent"), r.errors.join(" "));
});

test("a timing outside the nine values fails", () => {
  const v = minimalSheetData(); v.entries[0].timing = "Lunch";
  assert.equal(validate("sheet-data/1", v).ok, false);
});

test("an unknown top-level field passes (minor-version rule)", () => {
  const v = minimalSheetData(); v.futureThing = { x: 1 };
  assert.deepEqual(validate("sheet-data/1", v), { ok: true });
});

test("sheet-edits/1 example passes", () => {
  const e = { schema: "sheet-edits/1", slug: "bob", builtAt: "2026-11-07T00:00:00Z",
    overrides: { "spell:faerie-fire": { intent: ["Buff"] } }, plays: [{ id: "p1", name: "X", steps: [{ k: "uni:dash" }] }], state: { hp: 10 } };
  assert.deepEqual(validate("sheet-edits/1", e), { ok: true });
});

test("character-build/1 needs ddb and custom halves", () => {
  const b = { schema: "character-build/1", ddb: { characterId: 1 }, custom: { overrides: {}, extraEntries: [], fixes: [], modules: {}, notes: {} } };
  assert.deepEqual(validate("character-build/1", b), { ok: true });
  assert.equal(validate("character-build/1", { schema: "character-build/1", ddb: { characterId: 1 } }).ok, false);
});

test("state and plays accept the prototype schema names", () => {
  assert.deepEqual(validate("sheet-state/1", { schema: "toki-state/1", hp: 44 }), { ok: true });
  assert.deepEqual(validate("sheet-plays/1", { schema: "toki-plays/1", plays: [] }), { ok: true });
});

test("an unknown schema id throws", () => {
  assert.throws(() => validate("nope/1", {}), /nope\/1/);
});
