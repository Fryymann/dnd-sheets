# Spellcaster play, plan 1: spells in play — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every caster's prepared spells show on the Actions tab (with spell attacks and damaging save spells in the
Attacks table), the Spells tab filters by level, and every spell carries its attack, save, damage and duration from
DDB.

**Architecture:** The parser carries each class's caster kind and prepared limit, DDB's prepared flags and War
Caster's concentration advantage. A new pure module turns a DDB spell definition into the sheet's `spell` block; the
compiler merges it under the row's Sheet defaults and decides `spell.prepared`. The sheet engine (`src/sheet.html`)
reads the new fields; no new player state, so standalone sheets and `merge-edits` are unchanged in this plan.

**Tech Stack:** Node ESM, `node:test` unit tests (`npm run test:unit`), Playwright (`npm test`), JSON Schema 2020-12
(Ajv) in `schema/`.

**Spec:** `docs/superpowers/specs/2026-11-08-spellcaster-play-design.md` (sections 3, 4.1, 4.2 "starting list from
DDB" and limit, 4.3, 4.4). This is step 1 of the spec's section 7; plans 2–5 follow, each written after the previous
step ships.

## Global Constraints

- Notion is the source of truth; never hand-edit Sheet Data or Live State. Recompile with `node scripts/compile.mjs <slug>`.
- `sheet-data/1` changes are additive only; no field changes meaning (CLAUDE.md).
- Character-specific behaviour goes in a module, never the engine. Nothing in this plan is character-specific.
- Intent vocabulary is fixed: Damage, Control, Buff, Debuff, Protect, Heal, Move, Reveal, Utility.
- A row's `## Sheet defaults` and character overrides always win over values derived from DDB.
- Warn, never block.
- Phone width: no horizontal page scroll at 360 px. Colors only from the sheet's theme tokens (light and dark).
- Toki's numbers and plays must not change (spec section 3).
- Run `npm run test:unit` and `npm test` before publishing; republishing a live sheet needs Ian's explicit OK.
- Shell-free code edits (CLAUDE.md): use the Edit tool for code with escapes.

## Review Focus

1. A spell with **several damage parts of different dice** (Ice Storm 2d10 bludgeoning + 4d6 cold; Ice Knife 1d10
   piercing then 2d6 cold) must never show a summed or averaged number. Pinned in Task 2 and Task 4.
2. A character whose export has **no prepared flags** (Toki) must keep every spell prepared, so his Actions tab gains
   all 12 and nothing disappears. Pinned in Task 3.
3. A spell **listed twice** in an export (Bjorn's Misty Step: book + Fey Touched) must stay prepared if either copy
   is prepared or always prepared. Pinned in Task 1.
4. A **Sheet defaults `spell` block** (Toki's Bless, Bob's Faerie Fire) must keep every field it sets after the DDB
   merge. Pinned in Task 3.
5. **Cantrip damage** scales by character level, not slot (Ray of Frost 3d8 at level 13), and a cantrip never gets a
   `per`. Pinned in Task 2.

---

### Task 1: Parser — caster kind, prepared limit, prepared flags, concentration advantage

**Files:**
- Modify: `src/ddb/parse-export.mjs` (classes block near line 149; `addSpell` near line 182; modifiers near line 104; the returned `ddb` object near line 300)
- Test: `test/unit/parse-export.test.mjs`

**Interfaces:**
- Produces: `ddb.classes[i].caster: {kind: "spellbook"|"classList"|"chosen", preparedMax: number} | null`;
  `ddb.spells[i].prepared` is true if any copy of that spell in the export is prepared; `ddb.concAdvantage:
  {componentId: number} | null`.

- [ ] **Step 1: Write the failing tests**

```js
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
```

- [ ] **Step 2: Run them to verify they fail**

Run: `node --test test/unit/parse-export.test.mjs`
Expected: 3 failures (`caster` undefined, `concAdvantage` undefined; the prepared count may already pass — if so it
still guards the merge in Step 3).

- [ ] **Step 3: Implement in `src/ddb/parse-export.mjs`**

- A fixed table `CASTER_KIND = {Wizard: "spellbook", Cleric: "classList", Druid: "classList", Paladin: "classList",
  Ranger: "classList", Artificer: "classList", Bard: "chosen", Sorcerer: "chosen", Warlock: "chosen"}` (spec
  section 3: the class decides).
- `caster` per class: `null` when the class is not in the table; otherwise `{kind, preparedMax}` where `preparedMax`
  is `spellRules.levelPreparedSpellMaxes[level]` if that array exists, else `spellRules.levelSpellKnownMaxes[level]`.
- In `addSpell`, when the key already exists, OR in `prepared` as it already does `alwaysPrepared`.
- `concAdvantage`: the first modifier with `type === "advantage"`, `subType === "constitution-saving-throws"` and a
  `restriction` matching `/concentrat/i`, as `{componentId}`; else `null`.

- [ ] **Step 4: Run the unit suite**

Run: `npm run test:unit`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/ddb/parse-export.mjs test/unit/parse-export.test.mjs
git commit -m "feat(parse): caster kind and prepared limit by class; prepared flags; War Caster advantage"
```

### Task 2: The spell block from a DDB definition

**Files:**
- Create: `src/compile/spell-data.mjs`
- Test: `test/unit/spell-data.test.mjs`

**Interfaces:**
- Produces: `spellFromDdb(raw: object, {level: number, ability: "STR"|…|"CHA"|null}) → object` returning only the
  fields it can derive, from: `attack: true`, `save: "STR"|"DEX"|"CON"|"INT"|"WIS"|"CHA"`,
  `dice: {base: string, per?: string, flat?: number, mod?: string, type: string, types?: string[], kind?: "heal",
  onHit?: true}`, `parts: [{base: string, per?: string, type: string}]` (only for several damage modifiers with
  different dice; then no `dice`), `duration: {text: string, rounds: number}`.
  `dice.base`/`per` are `"NdM"` strings, the shape `spellDice()` in `src/sheet.html` already reads.

- [ ] **Step 1: Write the failing tests** (definitions from `tests/fixtures/ddb/bjorn-2026-11-08.json` and `bob-2026-11-08.json`, found by name)

```js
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
```

- [ ] **Step 2: Run them to verify they fail**

Run: `node --test test/unit/spell-data.test.mjs`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `spellFromDdb` in `src/compile/spell-data.mjs`**

Rules (spec 4.1), from the definition:
- `requiresAttackRoll` → `attack: true`; `requiresSavingThrow` with `saveDcAbilityId` 1–6 → `save` (STR…CHA).
- Damage modifiers (`type: "damage"`, `die.diceCount`/`diceValue`, `die.fixedValue` → `flat` when non-zero).
  `scaleType: "spellscale"`: `atHigherLevels.higherLevelDefinitions[0].dice` → `per`. `scaleType: "characterlevel"`:
  use the definition with the highest `level` ≤ `opts.level` as `base` (falling back to the modifier's own die), no
  `per`.
- All damage modifiers with the same dice → one `dice` with `type` = first, `types` when more than one type.
  Different dice → `parts`, in modifier order.
- Healing: a `bonus` modifier with subType `hit-points` → `dice` with `type: "healing"`, `kind: "heal"`, and
  `mod: opts.ability` when `usePrimaryStat` is true.
- `onHit: true` when `attack` and damage dice exist (the planner averages only on-hit dice).
- `duration` for `durationType` "Time" or "Concentration" with a `durationUnit` of Round, Minute, Hour or Day:
  `text` like "8 hours" / "1 round", `rounds` at 6-second rounds (Minute 10, Hour 600, Day 14400). Otherwise none.

- [ ] **Step 4: Run the tests**

Run: `node --test test/unit/spell-data.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/compile/spell-data.mjs test/unit/spell-data.test.mjs
git commit -m "feat(compile): spell attack, save, dice, parts and duration from a DDB definition"
```

### Task 3: Compile — merge spell data, decide prepared, casters and War Caster

**Files:**
- Modify: `src/compile/compile.mjs` (spell entries near line 76; `spellcasting` near line 186; `sourceName` helper near line 160)
- Modify: `schema/sheet-data-1.json` (`spellcasting.casters`, `concAdvantage`), `docs/sheet-data.md`
- Test: `test/unit/compile.test.mjs`

**Interfaces:**
- Consumes: Task 1 `ddb.classes[i].caster`, `ddb.spells[i].prepared`, `ddb.concAdvantage`; Task 2 `spellFromDdb`.
- Produces (Sheet Data): `entries[].spell` = `{...spellFromDdb(raw), ...existing fields, ...sheetDefaults.spell}` plus
  `prepared: boolean`; `spellcasting.casters: [{class: string, kind, preparedMax}]` (absent when none);
  `concAdvantage: string` (the source's name, e.g. "War Caster"), absent when none.

- [ ] **Step 1: Write the failing tests**

```js
test("Bjorn's spells carry DDB's attack, save and dice; prepared follows DDB's flags", () => {
  // compile Bjorn with rowsFrom(bj.definitions, {}) and an empty custom, as the derived-intent test does
  const fb = entryByName(sd, "Fireball").spell;
  assert.equal(fb.save, "DEX"); assert.deepEqual(fb.dice, { base: "8d6", per: "1d6", type: "fire" });
  assert.equal(fb.prepared, true);
  assert.equal(entryByName(sd, "Web").spell.prepared, false);
  assert.equal(entryByName(sd, "Prestidigitation").spell.prepared, true); // cantrip
  assert.equal(entryByName(sd, "Silvery Barbs").spell.prepared, true);    // always prepared
  assert.deepEqual(sd.spellcasting.casters, [{ class: "Wizard", kind: "spellbook", preparedMax: 17 }]);
  assert.equal(sd.concAdvantage, "War Caster");
});
test("a character with no prepared flags keeps every spell prepared (Toki)", () => {
  assert.ok(run().entries.filter((e) => e.kind === "spell").every((e) => e.spell.prepared === true));
});
test("a row's Sheet defaults spell block keeps every field it sets", () => {
  const sd = run();
  for (const e of sd.entries.filter((x) => x.kind === "spell")) {
    const own = (rows[e.ddbKey].sheetDefaults || {}).spell || {};
    for (const [k, v] of Object.entries(own)) assert.deepEqual(e.spell[k], v, `${e.name}.${k}`);
  }
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `node --test test/unit/compile.test.mjs`
Expected: the three new tests fail.

- [ ] **Step 3: Implement in `src/compile/compile.mjs`**

- Spell entry `spell` block order: `spellFromDdb(r.raw, {level: ddb.identity.level, ability})`, then today's fields,
  then `sd.spell` (Sheet defaults win), then `prepared`.
- `prepared` is true when: the spell is a cantrip, `alwaysPrepared`, has `free`, its DDB flag is set, or the
  character has no prepared flag on any spell (spec 4.2: "neither a sheet list nor DDB flags"). A spell whose
  `source` names a `chosen`-kind class is always prepared.
- `spellcasting.casters` from `ddb.classes` with a `caster`; `concAdvantage` = `sourceName(ddb.concAdvantage.componentId)`.
- Schema: add `casters` (array of `{class, kind, preparedMax}`) under `spellcasting` and a top-level `concAdvantage`
  string. Docs: one line each in `docs/sheet-data.md`'s spellcasting and entries rows, plus the `spell` block's new
  fields `parts`, `duration`, `prepared`.

- [ ] **Step 4: Run both suites; check Toki's parity**

Run: `npm run test:unit` then `npm test`
Expected: all pass. If `tests/parity.spec.js` fails, read the diff: new information (a DC tag that was blank) is
expected and the parity expectation may be updated; any **changed number** means a regression — stop and report.

- [ ] **Step 5: Commit**

```bash
git add src/compile/compile.mjs schema/sheet-data-1.json docs/sheet-data.md test/unit/compile.test.mjs
git commit -m "feat(compile): spells carry DDB attack, save and dice; prepared from DDB; casters; War Caster"
```

### Task 4: Sheet — prepared spells on the Actions tab and in the Attacks table

**Files:**
- Modify: `src/sheet.html` (`actionsPanel` near line 1260, `buildIndex` near line 846, the `castlvl` handler near line 1462, state helpers near line 527)
- Create: `tests/spells-in-actions.spec.js`

**Interfaces:**
- Consumes: Task 3 Sheet Data fields on `B.spells[i]` (merged by `toEngine`): `attack`, `save`, `dice`, `parts`,
  `prepared`, `free`, `lvl`, `time`.
- Produces: `spellPrepared(s) → boolean` in the engine (`s.prepared !== false`); plan 2 extends it with Live State.

- [ ] **Step 1: Write the failing Playwright tests** (Bob's fixture with Sheet Data overrides, as `tests/spellcasting.spec.js` does; add spells with `prepared`, `attack`, `save`, `dice`, `parts`)

```js
test("a prepared Reaction spell shows under Reactions with a SPELL tag; an unprepared one does not", …
  // Shield {lvl:1, time:"Reaction", prepared:true} visible in the Reactions section with tag text "1st";
  // Grease {lvl:1, time:"Action", prepared:false} absent from the Actions tab.
test("a spell attack and a damaging save spell join the Attacks table with spell to-hit and DC", …
  // Ray of Frost {lvl:0, attack:true, dice:{base:"3d8",type:"cold",onHit:true}} row shows sgn(spellAtk) and "3d8";
  // Fireball {lvl:3, save:"DEX", dice:{base:"8d6",per:"1d6",type:"fire"}} row shows "DEX" + spellDC and "8d6".
test("a spell with parts shows each part and never a sum", …
  // Ice Storm parts 2d10 bludgeoning + 4d6 cold: the row shows "2d10" and "4d6"; no "2d10+4d6" and no total.
test("the Spells: on chip hides every spell from the Actions tab, and is remembered", …
  // click chip → Shield and Ray of Frost gone from the tab; reload → still hidden.
test("a free cast shows its uses left beside the spell", …
  // Misty Step {free:"misty-step-free"} with a 1/LR resource shows "Free 1/1".
test("the Turn tab's list leaves out unprepared spells", …
  // Grease absent from "Everything Bob can do"; Shield present.
test("a plan step with an unprepared spell warns that it isn't prepared, not that it's missing", …
  // state.plan.steps [{k:"spell:grease"}] → warning text contains "isn't prepared"; no "isn't in Bob's build".
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx playwright test tests/spells-in-actions.spec.js`
Expected: all fail (spells absent from the Actions tab).

- [ ] **Step 3: Implement in `src/sheet.html`**

- `spellPrepared(s)`; `buildIndex` lists only spells that are castable **and** prepared, and keeps unprepared ones
  in a side map so `analyzePlan` can warn "<name> isn't prepared." (warn, never block) instead of "isn't in the build".
- `actionsPanel`: a chip `Spells: on/off` (state `actSpells`, persisted with `store("actspells", …)`). When on,
  each timing group (Action, Bonus Action, Reaction, Other) lists prepared spells with that `time` after the
  features, each with a SPELL tag (`Cantrip`/`1st`…) and `Free n/m` when it has `free`.
- Attacks table: after weapon rows, one row per prepared spell with `attack`, or with `save` and damage
  (`dice` not `kind: "heal"`, or `parts`): name + SPELL tag, range, to-hit button `spellAtk()` or text
  `"<save> <spellDC()>"`, damage button(s) from `spellDice` at the spell's own level (one button per part).
- The `castlvl` handler rolls each part separately when `parts` exists.
- Every new color from existing CSS tokens; the table already scrolls inside `.tscroll` on phones.

- [ ] **Step 4: Run both suites**

Run: `npm test` then `npm run test:unit`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/sheet.html tests/spells-in-actions.spec.js
git commit -m "feat(sheet): prepared spells on the Actions tab and in the Attacks table"
```

### Task 5: Sheet — the Spells tab's level chips and "Prepared only"

**Files:**
- Modify: `src/sheet.html` (`spellsPanel` near line 1295)
- Test: `tests/spells-in-actions.spec.js` (same file as Task 4)

- [ ] **Step 1: Write the failing Playwright tests**

```js
test("level chips show one level at a time, and All shows every level", …
  // chips: All, Cantrips, 1st… up to maxSlot(); clicking "2nd" leaves only the 2nd-level section and its slot row.
test("Prepared only hides unprepared spells; the chips combine", …
  // "Prepared only" + "1st" shows Shield, not Grease.
test("spells with parts show each part in the Hit / DC column's row", …
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx playwright test tests/spells-in-actions.spec.js`
Expected: the new tests fail.

- [ ] **Step 3: Implement in `spellsPanel`**

Chip state `spLevel` ("all" | 0…9) and `spPrepOnly` (boolean), both remembered with `store()`. Prepared spells get a
small "Prepared" mark. A level with no spells after filtering shows nothing (no empty section).

- [ ] **Step 4: Run both suites**

Run: `npm test` then `npm run test:unit`
Expected: all pass; the phone-width overflow test in `tests/pact.spec.js` still passes.

- [ ] **Step 5: Commit**

```bash
git add src/sheet.html tests/spells-in-actions.spec.js
git commit -m "feat(sheet): Spells tab level chips and Prepared only"
```

### Task 6: Roll out — fixtures, docs, recompile, rebuild

**Files:**
- Modify: `scripts/make-fixtures.mjs` (regenerate Toki and Bob fixtures), `tests/fixtures/*/sheet-data.json`
- Modify: `docs/guides/ddb-export.md` (lie 4: DDB's `prepared` flags are real in current exports; the
  `suspect-prepared` check stays for an all-false export), `docs/DEVLOG.md`
- Modify: `dist/*.html` (by the build)

- [ ] **Step 1: Regenerate fixtures and run everything**

Run: `node scripts/make-fixtures.mjs && npm run test:unit && npm test`
Expected: all pass; `git diff tests/fixtures` shows only added fields (`attack`, `save`, `dice`, `parts`,
`duration`, `prepared`, `casters`, `concAdvantage`), no changed numbers.

- [ ] **Step 2: Recompile the four live characters and rebuild**

Run: `for c in bjorn toki bob dyp; do node scripts/compile.mjs $c; done && node scripts/build.mjs`
Expected: each prints "Sheet Data written" with 0 warnings.

- [ ] **Step 3: Check Bjorn's numbers against the spec**

Run `node scripts/compile.mjs bjorn --out <scratch>/bjorn.json` and confirm: Ray of Frost attack, 3d8 cold;
Fireball DEX save, 8d6 fire; Shield Reaction, prepared; 17 prepared spells counted (16 flagged + the always-prepared
and cantrips counted separately); `concAdvantage` "War Caster".

- [ ] **Step 4: Docs and commit**

Update `docs/guides/ddb-export.md` lie 4 and add a DEVLOG entry. Ask Ian before changing CLAUDE.md's "`prepared` is
always false" line.

```bash
git add scripts/make-fixtures.mjs tests/fixtures docs dist
git commit -m "chore: spells in play rolled out; fixtures, docs and builds"
```

- [ ] **Step 5: Ask Ian to republish**

The live sheets (Bjorn, Toki, Bob) need republishing to get the new engine. Ask Ian's OK; publish each with the
same file path as before and the Notion `mcp` capability (`notion-fetch`, `notion-update-page`).
