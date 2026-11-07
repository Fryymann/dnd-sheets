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

import { playHash } from "../../src/import/play-hash.mjs";
const P = (id, name, steps = [{ k: "uni:dash" }]) => ({ id, name, steps });
const withBase = (friend, base) => edits({ plays: friend, basePlays: base.map((p) => ({ id: p.id, hash: playHash(p) })) });
const notion = (...ps) => ({ schema: "sheet-plays/1", plays: ps });
const decisionsOf = (r) => Object.fromEntries(r.playDecisions.map((d) => [d.id, d.decision]));

test("a play the friend didn't touch never overwrites a newer Notion version", () => {
  const base = P("p1", "Old");
  const r = planMerge(withBase([base], [base]), build(), notion(P("p1", "Ian's newer")), keys, "toki");
  assert.equal(r.plays.plays[0].name, "Ian's newer");
  assert.equal(decisionsOf(r).p1, "unchanged");
});

test("a play the friend changed replaces the Notion one when Notion hasn't changed", () => {
  const base = P("p1", "Old");
  const r = planMerge(withBase([P("p1", "Friend's")], [base]), build(), notion(base), keys, "toki");
  assert.equal(r.plays.plays[0].name, "Friend's");
  assert.equal(decisionsOf(r).p1, "changed");
});

test("a play the friend deleted is removed when Notion hasn't changed it", () => {
  const base = P("p1", "Old");
  const r = planMerge(withBase([], [base]), build(), notion(base), keys, "toki");
  assert.deepEqual(r.plays.plays, []);
  assert.equal(decisionsOf(r).p1, "deleted");
});

test("both changed: keep both, list a conflict", () => {
  const base = P("p1", "Old");
  const r = planMerge(withBase([P("p1", "Friend's")], [base]), build(), notion(P("p1", "Ian's")), keys, "toki");
  assert.deepEqual(r.plays.plays.map((p) => p.name).sort(), ["Friend's (friend's version)", "Ian's"]);
  assert.equal(decisionsOf(r).p1, "conflict");
});

test("friend deleted a play Ian changed since: Ian's is kept, listed as a conflict", () => {
  const base = P("p1", "Old");
  const r = planMerge(withBase([], [base]), build(), notion(P("p1", "Ian's")), keys, "toki");
  assert.equal(r.plays.plays[0].name, "Ian's");
  assert.equal(decisionsOf(r).p1, "conflict");
});

test("a new play is added", () => {
  const r = planMerge(withBase([P("p9", "New")], []), build(), notion(), keys, "toki");
  assert.equal(decisionsOf(r).p9, "added");
  assert.equal(r.plays.plays[0].name, "New");
});

test("play steps that aren't on the sheet are listed", () => {
  const r = planMerge(withBase([P("p9", "New", [{ k: "spell:wish" }, { k: "spell:bless" }, { k: "sep:round" }])], []), build(), notion(), keys, "toki");
  assert.deepEqual(r.playIssues, [{ play: "New", key: "spell:wish" }]);
});
