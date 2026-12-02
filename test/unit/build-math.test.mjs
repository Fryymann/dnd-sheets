import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPage, inlineMath } from "../../scripts/build.mjs";

const character = JSON.parse(readFileSync("characters/bob.json", "utf8"));

test("a built page declares DndMath once, with dnd-core's math and nothing that collides with the engine", () => {
  const html = buildPage(character, { mode: "standalone", sheetData: { schema: "sheet-data/1" } });
  assert.equal((html.match(/const DndMath = /g) || []).length, 1);
  assert.ok(!/^export /m.test(inlineMath()), "export keywords are stripped");
  for (const name of ["abilityMod", "skillTotal", "spellSaveDC", "armorClass"]) assert.ok(inlineMath().includes(name), name);
  // the module's names stay inside the wrapper: the engine declares its own acTotal, spellDC, spellAtk, saveBonus...
  assert.match(inlineMath(), /^<script>\nconst DndMath = \(\(\) => \{/);
  assert.ok(!/<!--@MATH-->/.test(html));
});
