# Reading a D&D Beyond export

For a person or an agent doing or checking a sync by hand. The parser is `src/ddb/parse-export.mjs`; the export checks
are `src/ddb/checks.mjs`. If this page and the code disagree, the code wins: fix the page.

## The envelope

```json
{ "source": "dndbeyond-character-v5", "exportedAt": "2026-11-08T08:50:48.320Z", "characterId": 143484152, "character": { ... } }
```

- `source` must be `dndbeyond-character-v5`. The parser throws on anything else.
- **Read `exportedAt` and say the date out loud.** Exports have arrived stale before (Toki's row had an Aug 13 export
  when the handoff said Nov 5).
- `characterId` is the DDB character ID. It is the only identity key: it is matched against the number in the
  Characters row's `DnD Beyond` URL (`https://www.dndbeyond.com/characters/<id>`). Names are not unique and DDB names
  drift ("Dyp" in Notion, "Dyp Schitt" in the export).

## Where things live

| Thing | Where in `character` | Notes |
| --- | --- | --- |
| Classes | `classes[]` | `level`, `definition` (class), `subclassDefinition`, `classFeatures[]`, `hitDiceUsed`. |
| Class and subclass features | `classes[].classFeatures[].definition` | Subclass features sit in the same list; they are the ones whose `classId` equals `subclassDefinition.id`. The subclass's own `classFeatures` are keyless summaries. |
| Species | `race`, with `race.racialTraits[].definition` | Traits are features of kind Species. |
| Feats | `feats[].definition` | Origin feats from the background are here too. |
| Background | `background.definition` | `grantedFeats[].featIds` points at the origin feat. |
| Class spells | `classSpells[]` | One group per class (`characterClassId`), each with `spells[]`. |
| Other spells | `spells.race`, `.class`, `.background`, `.item`, `.feat` | Source is the group name. A `feat` group spell is labelled by the feat found through `componentId`. |
| Items | `inventory[].definition` | `characterValues` with `typeId` 8 (name) and 9 (note) carry custom names and notes. |
| Creatures | `creatures[]` | Name is the player's (`"Tom"`), `definition.name` is the stat block ("Goat"). Bjorn has two Goats. |
| Modifiers | `modifiers.*` | Bonuses, proficiencies, expertise, languages, senses. All groups are merged. |
| Limited-use actions | `actions.*[].limitedUse` | Source of resource maximums and reset types. |
| Slots | `spellSlots[]`, `pactMagic[]` | Both are unreliable (see below). |
| Identity of any definition | `definition.definitionKey` | The "DDB Key" in Notion, e.g. `1088085227:1789209`. |

Every definition is unique by `definitionKey`. The same key can appear in several places in one export (a feat granted
by an option and listed under feats); the parser keeps one.

## The six lies

Each is worked around in the parser; the first five are also reported by a check in the import report.

1. **`isGranted: false` on chosen increases and proficiencies.** It only says the player chose them, not DDB. They
   still apply, so the parser counts every modifier. Check: `info-chosen-asi`.
2. **`spellSlots[].available` is 0.** Slots come from the class tables. Check: `suspect-spellslots`.
3. **`pactMagic[].available` is 0.** Same lie for a Warlock. Pact slots come from the Warlock class table. Check:
   `suspect-pactmagic`.
4. **`prepared` is always false.** Prepared state cannot be read from DDB. It is out of scope for the sync; players
   set it on the sheet. Check: `suspect-prepared`.
5. **Magic weapon bonuses are in `grantedModifiers`,** not in the name. A "Sword +1" can grant +2, and an
   unnamed item can grant +1. The sheet uses the granted modifiers. Check: `suspect-magic-bonus`.
6. **A later class's level-1 traits are listed as if they applied.** A multiclass export carries the second class's
   saves and starting proficiencies with `availableToMulticlass: false` (Dyp, a Rogue first, lists the Warlock's WIS
   and CHA saves). DDB's own sheet drops them; so does the parser, for classes that are not `isStartingClass`.

Not a lie, but easy to miss: a limited use with `statModifierUsesId` adds that ability's modifier (minimum 1), as
with Dark One's Own Luck (CHA).

## Slot rules (2024)

- **One caster class:** that class's table row at its level.
- **Several caster classes:** add up a caster level, then read the full-caster table. Each class adds its level
  divided by its `multiClassSpellSlotDivisor` (full 1, half 2, one-third 3), rounding up when the class's
  `multiClassSpellSlotRounding` is 2 and down otherwise. The rounding comes from the class data, not from the code.
- **A class counts as a caster only if its class or its chosen subclass `canCastSpells`.** Rogue casts nothing, but a
  Rogue (Arcane Trickster) counts as a one-third caster. A Rogue (Soulknife) counts for nothing.
- **Warlock levels never join the pool.** Pact Magic is separate: the Warlock table row at the Warlock level gives
  `{count, level}`, for example 2 slots of 4th level for Warlock 8. They return on a Short Rest. The sheet stores
  them as `spellcasting.pact`; regular slots stay in `spellcasting.slots`.
- **Mystic Arcanum** (Warlock 11+) is not modelled. Handle it when a character has it.
- A Rogue 10 (Soulknife) / Warlock 8 therefore has no regular slots and 2 Pact slots of 4th level. An older parser
  pooled them into `[4,3,3,3,2,1]`; that was wrong.

## Class spells belong to the class that granted them

A `classSpells` group is attributed through its `characterClassId`. A spell in `spells.class` carries a
`componentId`, which is attributed by looking for the class that owns that class feature, and failing that the class
option (`options.class`) whose own `componentId` is such a feature. This is why Dyp's Warlock spells say Warlock and
not Rogue (the old parser took `classes[0]`). Anything unattributed falls back to the label "Class".

## Features above the character's level

`classes[].classFeatures` runs to level 20 for the class and the chosen subclass. Features with `requiredLevel` above
the class level become **locked features**: rows exist for them, but the character's Build lists them in
`ddb.lockedFeatures` as `{key, level, unlock}` (unlock reads "Rogue 11"), and Sheet Data carries them in `locked`.

## What multiclass, spellbooks and creatures taught us

- **Multiclass:** each class has its own `classes[]` entry, `classSpells` group, ASI features and subclass choice.
  Same-named features ("Ability Score Improvement", "Spellcasting") appear once per class, with different keys.
  They are different rows; never merge them by name across classes.
- **A Wizard's spellbook** is not distinguishable in the export. Bjorn's single `classSpells` group holds 91 spells
  with every `prepared` false. The sheet lists all of them; the Wizard spellbook is a feature-review module
  candidate (see [feature-review.md](feature-review.md)).
- **Creatures** are parsed into `ddb.creatures` as `{name, type, groupId, ddbId}` and shown in the change summary.
  There is no Creatures database; they are review items only.
- **One key, different raw definitions.** War Caster has one key in Bjorn's and Dyp's exports but different
  `prerequisites`. The row hash ignores `VOLATILE_FIELDS` (`src/import/rows.mjs`) for this reason; see
  [sync-rules.md](sync-rules.md).

## Checking a parse by hand

Run `node scripts/sync-plan.mjs <export.json>`. It reads Notion and writes nothing, and its "Export checks" line
lists the check codes that fired. For the raw numbers use `facts` in the plan JSON (`--out plan.json`): class levels,
ASI levels taken, regular slots, pact, legacy definitions and counts.
