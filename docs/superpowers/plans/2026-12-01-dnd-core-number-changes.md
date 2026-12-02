# dnd-core switch: what changes on your sheets

For Ian's approval (Task 9 gate). Compared the code before the switch with the code after, on all four characters. A
fresh reviewer read the diff; its two real findings are fixed (below).

## The result

**No number on any of the four sheets changes today.**

| Check | Result |
| --- | --- |
| Compiled Sheet Data from fixtures (Bob, Toki, Bjorn, Dyp), before vs after | 6 differences, all new fields (below) |
| Compiled Sheet Data from live Notion (Bob, Toki, Bjorn), before vs after | 0 differences |
| Numbers the sheet displays (18 skills, 6 saves, initiative, AC, spell DC and attack), before vs after | 0 differences on all four |
| dnd-sheets unit tests | 205 pass (250 before, minus the 47 that moved to dnd-core, plus 2 new) |
| Browser tests | 78 pass (76, plus 2 new for multiclass and single-class spell DC) |

The approved rule changes only bite when a character has the thing. None of the four does: no half-proficiency skill,
no feat or item bonus naming a skill, no character with two casting classes. They apply the day one does:

- Half proficiency rounds down.
- A skill bonus from an item or feat (a numeric one) counts for that skill and its passive score.
- A character with **two or more** casting classes uses each class's own ability and bonuses for that class's spells.
  With one casting class the sheet keeps its sheet-wide numbers, so a hand fix on `spellcasting.dcBonus` still counts.
  (The reviewer caught that my first version overrode those fixes; fixed and tested.)

## What is new in the data (additive, nothing displayed changes)

- `spellcasting.casters[].ability` on every caster (Bob INT, Toki CHA, Bjorn INT, Dyp CHA), plus `dcBonus` 1 and
  `attackBonus` 2 for Bjorn's Wizard.
- `skillBonuses` (empty for all four, so absent).

## Decision for you: numberless bonuses on sheets

D&D Beyond stores some bonuses with no number: "add your proficiency bonus" (Alert's initiative) and "add an ability
modifier" (Aura of Protection's saves; Divine Order: Thaumaturge's Arcana and Religion). The old parser dropped them.
dnd-core now reads them, and **`characterView` (the Brackenwall party view) counts them**.

**Your sheets do not.** I held them back because they are not among the three changes you approved. The sheet still adds
only the numeric bonuses, as before. Today the result is the same either way, because Bob's Alert and Toki's Aura are
already hand-made fixes on their sheets.

If you want sheets to count them too, it is a one-line change in `compile.mjs` (use `allSaveBonuses`,
`allInitiativeBonuses` and `skillBonuses` without `scaled: false`). The effect: a freshly imported character with Alert or
an Aura gets the bonus without a hand fix. Known limits if you turn it on: the value comes from the export's scores, not a
hand-fixed score, and the rule's "minimum of +1" (Aura of Protection, Thaumaturge) isn't in D&D Beyond's modifier.

## Before the next D&D Beyond re-import

The live Sheet Data compiles from the `ddb` half of each Character Build page, stored by an older import: no
`scaledBonuses`, no `casters`. Live sheets are unchanged until you re-import. After a re-import, Bob's and Toki's
hand-made `initiative` and `saveBonuses` fixes replace the whole list (they carry no `ddbWas`), so no double counting and
no stale-fix warning.

## Known gaps (not fixed)

- Passive-score bonuses named `passive-perception` and the like (the Observant feat) are not read by the sheet or
  `characterView`. No fixture has one.
- `dnd-core`'s corrections can add a bonus, but it shows as "Bonus" rather than the feature's name, and nothing in
  dnd-sheets reads `spell.atWill`. Both are moot while the corrections list is empty.

## Not done

- **Dyp's live baseline.** One of Dyp's game-data rows in Notion has no "Sheet defaults" block (page
  `87bfe8ec-ae8f-8227-b27f-01ced82fa2a0`), so `compile.mjs dyp` fails today, before and after my change. His fixture
  comparison is clean. Someone needs to add the block to that row.
- **Nothing is committed, published or recompiled in Notion** on the dnd-sheets side. `dist/*.html` in the working tree is
  rebuilt with the new math; `git checkout dist` puts it back. The dependency is `file:../dnd-core` until the dnd-core
  repo is public and tagged.
- **`npm test` fails on this machine** because the folder name `d&d` breaks Windows' command shell. Run
  `node scripts/build.mjs` then `node node_modules/@playwright/test/cli.js test`, or rename the folder.
