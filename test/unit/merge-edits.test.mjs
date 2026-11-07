import { test } from "node:test";
import assert from "node:assert/strict";
import { planMerge } from "../../src/import/merge-edits.mjs";

const build = () => ({ schema: "character-build/1", ddb: { characterId: 1, spells: [{ key: "x" }] },
  custom: { overrides: { "act:paladin-s-smite": { key: "act:paladin-s-smite-divine-smite", action: { res: "smite" } } }, extraEntries: [], fixes: [], modules: {}, notes: {} } });
const plays = () => ({ schema: "sheet-plays/1", plays: [{ id: "p1", name: "Old", steps: [{ k: "uni:dash" }] }] });
const keys = new Set(["spell:bless", "act:paladin-s-smite-divine-smite", "uni:dash"]);
const edits = (over = {}) => ({ schema: "sheet-edits/1", slug: "toki", builtAt: "2026-11-07T00:00:00Z", overrides: {}, plays: [], state: {}, ...over });

test("an intent override lands in custom.overrides", () => {
  const r = planMerge(edits({ overrides: { "spell:bless": { intent: ["Buff", "Protect"] } } }), build(), plays(), keys, "toki");
  assert.deepEqual(r.overrides["spell:bless"].intent, ["Buff", "Protect"]);
  assert.deepEqual(r.applied, ["spell:bless"]);
});

test("an edit to a renamed entry merges into the override that carries that key", () => {
  const r = planMerge(edits({ overrides: { "act:paladin-s-smite-divine-smite": { timing: "Free" } } }), build(), plays(), keys, "toki");
  assert.equal(r.overrides["act:paladin-s-smite"].timing, "Free");
  assert.equal(r.overrides["act:paladin-s-smite"].action.res, "smite");
  assert.equal(r.overrides["act:paladin-s-smite-divine-smite"], undefined);
});

test("an override for a key not on the sheet is skipped and listed", () => {
  const r = planMerge(edits({ overrides: { "spell:wish": { intent: ["Buff"] } } }), build(), plays(), keys, "toki");
  assert.deepEqual(r.skipped, [{ key: "spell:wish", reason: "no-such-entry" }]);
  assert.equal(r.overrides["spell:wish"], undefined);
});

test("a play with an existing id replaces it; a new id is appended", () => {
  const r = planMerge(edits({ plays: [{ id: "p1", name: "New", steps: [{ k: "spell:bless" }] }, { id: "p2", name: "Two", steps: [] }] }), build(), plays(), keys, "toki");
  assert.deepEqual(r.plays.plays.map((p) => [p.id, p.name]), [["p1", "New"], ["p2", "Two"]]);
  assert.equal(r.plays.schema, "sheet-plays/1");
});

test("an edits file for another character is refused", () => {
  assert.throws(() => planMerge(edits({ slug: "bob" }), build(), plays(), keys, "toki"), /bob/);
});

test("an invalid edits file is refused with the schema errors", () => {
  assert.throws(() => planMerge({ schema: "sheet-edits/1", slug: "toki" }, build(), plays(), keys, "toki"), /builtAt|overrides/);
});

test("the ddb half is never touched", () => {
  const b = build();
  const before = JSON.stringify(b.ddb);
  planMerge(edits({ overrides: { "spell:bless": { note: "x" } } }), b, plays(), keys, "toki");
  assert.equal(JSON.stringify(b.ddb), before);
});
