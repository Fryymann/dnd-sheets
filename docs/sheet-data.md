# Sheet data contract (`sheet-data/1`)

Sheet Data is the only input a sheet reads, apart from its own state and saved plays. The compiler
(`scripts/compile.mjs`) writes it from Notion; live sheets fetch it from the character's **Sheet Data** page and
standalone sheets carry it embedded. The machine-checked definition is `schema/sheet-data-1.json`; this page explains it.

## Versioning

- `schema` is `"sheet-data/1"`.
- **Minor changes** add fields. The sheet ignores fields it doesn't know, and the JSON Schema allows them.
- **Breaking changes** remove a field or change what one means. They need `sheet-data/2`, and the engine states which
  major versions it reads.

## Rules the compiler follows

- **Resolved, not raw.** Every entry arrives with its final timing, intent, planner hints and rules text. The sheet does
  no lookups and no merging (except a standalone sheet's on-device edits, below).
- **No derived numbers.** To-hit, save DCs, AC totals, passives and spell attack are computed by the sheet from base
  values (abilities, `prof`, `ac`, attack `ability`/`magic`). Sheet Data carries the base values and where they came from.
- **Entry keys are stable.** `prefix:slug` where prefix is `atk`, `act`, `spell`, `feat`, `item` or `uni` and slug is
  the name lowercased with runs of other characters turned into `-`. Saved Plays and Live State refer to entries by key.

## Resolution order (timing, intent, planner hints)

Later wins:

1. Engine fallback: attacks default to intent `["Damage"]`; a timing DDB doesn't map becomes `Other`; spells and
   features take the timing implied by their DDB casting time / activation.
2. The game-data row: **Default Timing**, **Default Intent**, and the `## Sheet defaults` JSON block.
3. The character's override in Character Build `custom.overrides[key]`: `intent` replaces the list, `intentAdd`
   appends; `note` replaces, `noteAdd` appends; any other field replaces.
4. Standalone sheets only: the friend's on-device edits (`sheet-edits/1`), applied by the sheet at load.

`entries[].overridden` names the fields step 3 changed, so the sheet can mark them.

## Top level

| Field | Meaning |
| --- | --- |
| `schema`, `compiledAt`, `characterId`, `slug` | Identity of this compile. `characterId` is the Notion page id of the character's row. |
| `identity` | `name`, `level`, `species`, `background`, `classLine`, appearance fields. |
| `abilities` | Scores `STR`…`CHA` with every increase applied. |
| `prof` | Proficiency bonus. |
| `saveProf`, `saveBonuses` | Proficient saves; flat bonuses `[{src, v}]`, including ones D&D Beyond gives as “your ability modifier” (Aura of Protection) worked out from the scores at compile time. |
| `skillBonuses` | Flat bonuses to one skill’s checks and passive score: `[{skill, src, v}]`. Absent when none. |
| `skills` | `{Skill: rank}`, rank 0.5 (half), 1 (proficient) or 2 (expertise). Skills not listed are rank 0. |
| `ac` | `{armor, armorItem, base, dex: "full"|"max2"|"none", parts: [{src, v}]}` — base value and parts; the sheet totals it. |
| `initiative` | Bonuses `[{src, v}]` on top of DEX; optional `initiativeNote`. |
| `speed`, `hp`, `senses`, `defenses`, `training` | As on the prototype sheets. `hp.dice` is `[{die, n}]` per class. `defenses` (`{immunities, resistances}`) comes from DDB `immunity` and `resistance` modifiers, a restriction kept in brackets; a `custom.fixes` entry still replaces it. |
| `spellcasting` | `{ability, slots: [n1, n2, …], attackBonus?, dcBonus?, pact?: {count, level}}`. `attackBonus` and `dcBonus` are added to the spell attack bonus and save DC; they come from DDB `bonus` modifiers (`spell-attacks`, `spell-save-dc`, and the `<class>-` forms for a class the character has) and are absent when 0. `slots` are regular slots only. `pact` is Warlock Pact Magic: `count` slots, all of `level`; absent for non-Warlocks. Either kind can cast any of the character's spells: a pact slot casts any spell of `level` or lower, always at `level`, and returns on a Short or Long Rest. `casters` is `[{class, kind, preparedMax, ability?, dcBonus?, attackBonus?}]`, one per spellcasting class (`ability`, `dcBonus` and `attackBonus` are that class’s own: a spell whose `src` is the class uses them, other spells the sheet-wide ones): `kind` is `spellbook`, `classList` or `chosen` (how it prepares), `preparedMax` its prepared limit from DDB (null if DDB has none); absent for a non-caster. |
| `concAdvantage` | Name of what gives advantage on concentration saves (DDB's `advantage` / `constitution-saving-throws` modifier restricted to concentration, e.g. "War Caster"); absent when nothing does. A `custom.fixes` entry can still set it. |
| `resources` | `[{id, name, max, reset, srRegain?, type?: "pool"}]`; `reset` SR or LR resets on rests, anything else ("Consumable", "7 days") is shown as text. |
| `effects` | Toggles that gate entries, e.g. Jump: `[{id, name, duration, note, castHint?}]`. |
| `currency`, `inventory` | Starting coins (the sheet then keeps them in state); items `{name, qty, wt, canEq, eq, magic, rarity, note}`. |
| `entries` | Everything the character can do (below). |
| `features` | `[{name, kind, src, desc}]` for the Features & Traits tab. |
| `locked` | `[{key, name, unlock, level}]`: features above the character's level (Character Build `ddb.lockedFeatures`), sorted by level then name; `[]` when none. `key` is the row's DDB key, `unlock` a short condition such as "Rogue 11". Not entries: they never appear in `entries`, `features`, the action list, the planner or filters. The sheet shows them in one collapsed "Coming later" group. An absent `locked` reads as `[]`. |
| `modules` | `{moduleId: {config}}` for each module the character uses. |
| `warnings` | `[{code, message, key?}]`: compile-time problems the sheet shows: `orphaned-override`, `stale-fix` (DDB changed since a fix was checked), `duplicate-key` (two entries with one key; the hand-made one is kept). |
| `rulesPage` | Present only when rules text didn't fit; the page id of a Sheet Rules page. |

## Entries

```json
{
  "key": "spell:faerie-fire", "kind": "spell", "name": "Faerie Fire",
  "timing": "Action", "intent": ["Buff", "Reveal"],
  "planner": {"grantsAdv": true, "advNote": "Attacks against outlined targets have Advantage", "free": "ff-free"},
  "src": "Cartographer", "rules": {"meta": "1st-level evocation · Action · 60 ft · Concentration", "text": "…"},
  "legacy": false, "ddbKey": "1118725998:2619079", "overridden": [],
  "spell": {"lvl": 1, "range": "60 ft", "conc": true, "save": "DEX"}
}
```

- `kind` is `attack`, `action`, `spell`, `feature` or `item`, and the entry carries a block of the same name with the
  kind's fields. Those fields are the prototype Build Data fields (recreation guide §7): attacks `{sub, item,
  castAction, ability, magic, dmgBonus, range, dmg, versatile, type, extra, tags, note}`; actions `{res, dice,
  diceType, noAvg, desc}`; spells `{lvl, range, conc, save, attack, free, effect, turn, dice, parts, duration,
  prepared, note}`.
- A DDB spell's `attack`, `save`, `dice`, `parts` and `duration` come from its DDB definition; the row's Sheet
  defaults `spell` block wins field by field, except that its `dice` or `parts` replaces both derived ones. `parts` (`[{base, per?, flat?, type}]`) replaces `dice` when the damage
  rolls differ per type; `duration` is `{text, rounds}` for a timed spell. `prepared` is true for cantrips,
  always-prepared and free-cast spells, spells DDB flags as prepared, every spell of a `chosen` caster, every spell
  that is not a class spell (from an item, species, feat or background), and every
  spell of a character whose export flags none; an extra entry is prepared unless its block says otherwise.
- `timing` is one of Attack, Action, Bonus Action, Reaction, Rider, Movement, Free, Passive, Other.
- `intent` uses only Damage, Control, Buff, Debuff, Protect, Heal, Move, Reveal, Utility.
- `planner` holds the hints the turn planner reads: `grantsAdv`, `advNote`, `grantsAction`, `moveFt` (number or
  `"half"`), `once`, `requires` (an effect id), `needsAttack`.
- `ddbKey` is null for entries that aren't in DDB (Character Build `custom.extraEntries`).

## Other schemas

| Schema | Page | Written by |
| --- | --- | --- |
| `character-build/1` | Character Build | importer (`ddb`), Ian/Clyde (`custom`) |
| `sheet-state/1` (reads `toki-state/1`) | Live State | live sheet only |
| `sheet-plays/1` (reads `toki-plays/1`) | Saved Plays | live sheet; `merge-edits` |
| `sheet-edits/1` | a file a friend exports | standalone sheet |

Live State notes: `pactUsed` (integer) counts spent Pact Magic slots. The sheet writes it only when Sheet Data has
`spellcasting.pact`; a state without it reads as 0, and a value above `pact.count` is clamped on load. Short and Long
Rests set it to 0.

## Page size budget

Measured 2026-11-07 with `scripts/probe-size.mjs`:

- A 147,429-character JSON block (one code block, 74 rich-text chunks of up to 2,000 characters) round-trips through
  the Notion API unchanged.
- The same page read through the claude.ai Notion connector's `notion-fetch` (what live sheets use) arrives whole:
  the fenced block parses and its last entry is present. No truncation flag.

So a compiled Sheet Data page may use one block up to `MAX_JSON_CHARS` (190,000 characters, `src/notion/pages.mjs`).
The writer refuses anything larger (`PageTooLargeError`); the compiler then splits rules text into a Sheet Rules page.
