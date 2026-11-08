import { test } from "node:test";
import assert from "node:assert/strict";
import { spellSlots } from "../../src/ddb/parse-export.mjs";

const FULL = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1],
];
// Rows indexed by class level (row 0 unused), nine entries each, like the export.
const rows = (byLevel) => [new Array(9).fill(0), ...Array.from({ length: 20 }, (_, i) => {
  const r = new Array(9).fill(0);
  (byLevel(i + 1) || []).forEach((n, j) => { r[j] = n; });
  return r;
})];
const FULL_ROWS = rows((l) => FULL[l - 1]);
const HALF_ROWS = rows((l) => (l < 2 ? [] : FULL[Math.ceil(l / 2) - 1]));
const THIRD_ROWS = rows((l) => (l < 3 ? [] : FULL[Math.max(1, Math.floor(l / 3)) - 1]));
const ART_ROWS = rows((l) => FULL[Math.ceil(l / 2) - 1]);
const PACT_ROWS = rows((l) => {
  const count = l >= 11 ? 3 : l >= 2 ? 2 : 1;
  const lv = Math.min(5, Math.ceil(l / 2));
  const r = []; r[lv - 1] = count; return r;
});

function cls(name, level, { canCast = true, subCanCast = false, divisor = 1, rounding = 1, table = FULL_ROWS } = {}) {
  return {
    level,
    definition: { name, canCastSpells: canCast, multiClassSpellSlotDivisor: divisor, multiClassSpellSlotRounding: rounding, spellRules: { levelSpellSlots: table, multiClassSpellSlotDivisor: divisor, multiClassSpellSlotRounding: rounding } },
    subclassDefinition: subCanCast ? { canCastSpells: true, spellRules: { levelSpellSlots: table, multiClassSpellSlotDivisor: divisor, multiClassSpellSlotRounding: rounding } } : null,
  };
}
const warlock = (l) => cls("Warlock", l, { divisor: 1, table: PACT_ROWS });

test("Warlock alone has only pact slots", () => {
  assert.deepEqual(spellSlots([warlock(8)]), { slots: [], pact: { count: 2, level: 4 } });
});
test("a non-casting Rogue does not count", () => {
  const rogue = cls("Rogue", 10, { canCast: false, divisor: 3, table: THIRD_ROWS });
  assert.deepEqual(spellSlots([rogue, warlock(8)]), { slots: [], pact: { count: 2, level: 4 } });
});
test("Paladin 6 + Warlock 3: Warlock stays out of the pooled slots", () => {
  const pal = cls("Paladin", 6, { divisor: 2, rounding: 2, table: HALF_ROWS });
  assert.deepEqual(spellSlots([pal, warlock(3)]), { slots: [4, 2], pact: { count: 2, level: 2 } });
});
test("Wizard 5 + Warlock 2: single counted caster uses its own table", () => {
  assert.deepEqual(spellSlots([cls("Wizard", 5), warlock(2)]), { slots: [4, 3, 2], pact: { count: 2, level: 1 } });
});
test("Eldritch Knight subclass counts as a caster", () => {
  const fighter = cls("Fighter", 7, { canCast: false, subCanCast: true, divisor: 3, table: THIRD_ROWS });
  assert.deepEqual(spellSlots([fighter, cls("Wizard", 3)]).slots, [4, 3, 2]);
});
test("Fighter 2 + Artificer 3 and Paladin 15 alone", () => {
  const fighter = cls("Fighter", 2, { canCast: false, divisor: 3, table: THIRD_ROWS });
  assert.deepEqual(spellSlots([fighter, cls("Artificer", 3, { divisor: 2, rounding: 2, table: ART_ROWS })]).slots, [3]);
  assert.deepEqual(spellSlots([cls("Paladin", 15, { divisor: 2, rounding: 2, table: HALF_ROWS })]), { slots: [4, 3, 3, 2], pact: null });
});
