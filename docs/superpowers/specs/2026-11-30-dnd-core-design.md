# dnd-core: one D&D Beyond parser and character math for every project

Status: draft for Ian's approval (Clyde, 2026-11-30). Reviewed by a fresh builder check; its questions are settled below.

## Why

Two of Ian's projects read D&D Beyond character exports:

- **dnd-sheets** (this repo): play sheets for campaigns where Ian is a player. It has a full parser
  (`src/ddb/`), spell derivation (`src/compile/spell-data.mjs`), and character math inside the sheet engine
  (`src/sheet.html`, "derived numbers").
- **Brackenwall** (`Fryymann/rp-dnd-brackenwall`): the session app for the campaign Ian DMs. Players keep
  playing and managing their characters in D&D Beyond. Ian exports every character regularly and the app
  imports them so he can see, while prepping, **who has what spells, feats, equipment and inventory**, and
  each character's **quick stats**: ability scores, saves, skills, passive scores. He uses that with his own
  judgment to adjust the encounter or scenario and to give players chances to use what their characters can
  do in creative ways. Today Brackenwall only reads name, species, classes and base HP (`hud/lib/party.js`).

Ian doesn't want the same work done twice, possibly in different ways. Both projects should get their
character data from one place. If the same export gave a different Perception in Brackenwall than on a
sheet, that would be exactly what he's trying to avoid.

## Goals

1. One package, **dnd-core**, that turns a D&D Beyond export into:
   - **lists**: spells, feats, features, items and currency, with names resolved;
   - **quick stats**: plain numbers (see "Character stats" below).
2. dnd-sheets uses it instead of its own copies, with **no change to any sheet**. The compiled Sheet Data
   for every character with a fixture stays identical, and all tests pass.
3. Brackenwall can install it and build its party view on it. The view itself is Wren's work, not part of
   this design.
4. A change to dnd-core reaches a project only when that project chooses to take it.

## Non-goals

- No Notion, database, files or network. dnd-core is pure functions: an export goes in, data comes out.
  Each project keeps its own storage: Notion for dnd-sheets, SQLite for Brackenwall.
- No screens. The sheet engine's look and behavior, and Brackenwall's panels, stay in their projects.
- No "who can make this check" tool, and no formulas shown to the DM. Ian reads the numbers and decides.
- No publishing to the npm registry.
- Nothing about Brackenwall's quest-item panel or loot history. Ian enters those in the app; they don't come
  from D&D Beyond.

## Anti-goals (failure even if it works)

- **Two copies of a rule.** If a modifier, skill total or slot table is computed in two places, a fix will
  eventually land in only one of them.
- **A dnd-core change quietly changing a sheet** Ian uses in someone else's campaign.
- **D&D Beyond's known-bad fields leaking through.** The four known ones (chosen proficiencies have
  `isGranted:false`, `spellSlots[].available` is 0, `prepared` is always false, magic weapon bonuses sit in
  `grantedModifiers`) and the multiclass save-proficiency case must stay handled. `checks` must keep reporting
  them.
- **A number that breaks the rules as written.** D&D Beyond is not the authority. Where it misses a feat's or
  spell's effect, dnd-core corrects it. A difference from D&D Beyond is allowed only when it carries the rule
  that justifies it.

## Approaches considered

- **A. Separate repo, installed from a GitHub tag (chosen by Ian).** A new public repo `Fryymann/dnd-core`.
  Projects depend on `github:Fryymann/dnd-core#vX.Y.Z`. To change it, you tag a release and each project
  bumps its version when it wants. This costs a release step, but each project decides when to update.
- B. A copy in each project, with a test that fails when the copies differ. There's no release step, but it's
  still two copies, which is the drift Ian wants to end. Rejected.
- C. One repo holding both products. Ian wants the products kept separate, and the Brackenwall repo is
  campaign-specific. Rejected.

## Decisions

- **Which rule wins (Ian, 2026-11-30): rules as written first, then D&D Beyond, then the sheet's current
  behavior.** "Rules as written" means the text of the feat, spell, feature or item (D&D 2024). Ian has seen
  D&D Beyond leave things out. Some casters get to cast certain spells at will instead of spending a slot,
  and D&D Beyond's sheet doesn't show it. Bonuses and modifiers from feats often don't reach its stats.
  So where the sheet's math disagrees with D&D Beyond today, the sheet changes to whatever is correct:
  - half proficiency rounds down;
  - skill and passive bonuses from items and feats count;
  - a multiclass caster's spell DC and attack use each class's own casting ability.
- **Public repo.** It holds rules logic and no campaign data, and dnd-sheets and Brackenwall are both
  public already. *(Clyde's call.)*
- **ES modules, no runtime dependencies,** and Node 22 or later (this machine runs 24). dnd-sheets is
  already ESM. Brackenwall's HUD scripts are CommonJS and can `require()` an ESM package on Node 22+. Its
  planned SvelteKit app is ESM.
- **Semantic version tags.** A change to an output's shape or meaning is a major version. A new field is a
  minor version. A fix that changes a number is at least a minor version, and its CHANGELOG entry names the
  number. *(Clyde's call.)*
- **The code moves; it isn't rewritten.** The parser, checks and spell derivation move from dnd-sheets with
  their tests. The behavior is proven unchanged by the dnd-sheets tests and the Sheet Data parity check
  below.

## What's in it

### Moved as is from dnd-sheets

| Today | In dnd-core |
| --- | --- |
| `src/ddb/parse-export.mjs` (`parseExport`, `spellSlots`, `timingOf`, `castingTime`, `rangeText`, `sourceText`) | `parse` |
| `src/ddb/checks.mjs` | `checks` |
| `src/ddb/html-text.mjs` | `text` |
| `src/compile/spell-data.mjs` (`spellFromDdb`) | `spells` |

`parseExport(envelope)` keeps its output: `{ definitions, ddb, checks }`. It still rejects any envelope whose
`source` isn't `dndbeyond-character-v5`. Ian's Chrome extension produces that format for both projects; the
three Brackenwall exports in `dnd_beyond_exports/` were checked on 2026-11-30.

### New: the character math

Small pure functions for one place to compute each rule. They take plain inputs: scores, proficiency bonus,
proficiency rank (0, 0.5, 1 or 2), and bonus lists. They're used by `characterView` below and by the
dnd-sheets sheet engine:

- ability modifier;
- save total, skill total (half proficiency rounds down) and passive score (10 + skill + passive bonuses);
- initiative;
- spell save DC and spell attack;
- AC from armor, its DEX rule and the bonus parts.

The formulas move out of `src/sheet.html` ("derived numbers"). **How the sheet gets them:** the sheet engine
stays a classic script. `scripts/build.mjs` and `build-standalone.mjs` read the math module from
`node_modules/dnd-core`, strip its `export` keywords, wrap it, and inline it into the built page, so
`dist/*.html` stays a single self-contained file. The engine is not converted to an ES module. The sheet's own
rules on top (stowed armor, Max HP bonus, mounts, effects) stay in the sheet. *(Clyde's call: this keeps the
math in one place for the smallest build change.)*

### Moved from `compile.mjs`: rules read from the export alone

Any rule in `src/compile/compile.mjs` that needs only the export moves to dnd-core. `characterView` needs these
rules too, and leaving them in dnd-sheets would make a second copy:

- the spellcasting ability;
- spell attack and DC bonuses, including the per-class spell-bonus filter;
- save and initiative bonus lists;
- AC from armor (around lines 172–179);
- the prepared rule;
- free casts, locked features, feature kind, and the split of proficiencies into armor, weapons, tools and
  languages.

These functions take the export's raw definitions. Notion game-data rows already carry the same definition as
`row.raw`, so `compile.mjs` passes those in. What stays in `compile.mjs` is what needs Notion or Ian's hand
work: names curated in Notion, a row's Sheet defaults, `custom` overrides and fixes, intent, and entry keys.
*(Clyde's call, from the builder check.)*

**Prepared flags.** "`prepared` is always false" is no longer true for every export. Two of the three
Brackenwall exports carry real prepared flags: Hollenjo has 8 of a maximum of 9, and Fryinious has 5 of 14.
`characterView` reports D&D Beyond's flags as given. When a prepared caster has no spells flagged, it says
"not marked" rather than guessing that all are prepared. dnd-sheets keeps its current rule until a separate
decision changes it. *(Clyde's call.)*

### New: rules corrections, where D&D Beyond falls short

A list in dnd-core of the places where D&D Beyond's export leaves out what the rules say. Each entry has:

- **what it matches:** a feat, spell, class feature, invocation or item, by its D&D Beyond definition key;
- **what it changes:** a bonus to a stat, a spell becoming castable at will (no slot), a new use count, and so
  on;
- **the rule:** the source and a short quote or paraphrase of the text that requires it;
- **a test:** using an export that has the thing.

`parseExport` and `characterView` apply the matching corrections. The result says which ones applied, so a
number that differs from D&D Beyond shows its reason. Both products get the same corrections, so a fix made
for Brackenwall also fixes Ian's sheets.

- **Ian approves each correction.** A correction is a reading of the rules, like the **Reviewed** checkbox on
  a game-data row, so an entry lands only with his OK. *(Clyde's call.)*
- **The list starts with what Ian has already noticed:** at-will casting and missing feat bonuses. It grows
  as Ian finds more, including in check 3 below. Adding an entry is a minor version.
- **Not a rules engine.** The list holds known gaps, each written out. dnd-core doesn't try to read rules text
  and work out effects on its own.
- **In dnd-sheets,** Notion's Sheet defaults and `custom` fixes stay what they are: presentation and
  per-character hand work. A rules correction that applies to everyone belongs in dnd-core instead.

### New: one call for "this character, at a glance"

`characterView(envelope)` runs `parseExport` and returns plain data. It's Brackenwall's single entry point,
and it's what makes the party view possible.

- `identity`: name, level, species, background, class line, characterId, exportedAt.
- `stats` (numbers only, no formulas):
  - ability scores and modifiers, proficiency bonus;
  - each save's total and whether it's proficient;
  - each skill's total and rank (none, half, proficient, expert);
  - passive Perception, Insight and Investigation;
  - initiative, AC, speed, max HP and hit dice;
  - spell save DC and spell attack for each casting class;
  - senses, resistances, immunities, languages and other proficiencies.
- `spells`: name, level, school, source (class, feat, species, item…), prepared or always prepared, ritual,
  concentration, and free casts. Spell details come from `spellFromDdb`: attack or save, dice and duration.
- `feats` and `features`: name, source and level. Locked (future) features are listed separately.
- `items`: name (the player's custom name if they gave one), quantity, equipped, attuned, rarity, whether it
  needs attunement, category, and the player's note.
- `currency`, `checks` (from `parseExport`, so the app can show "this export has a known problem").

Cross-party questions ("who has Misty Step?") are left to the app. It has every character's view and
groups them however its panels need.

## Proving it

1. **dnd-sheets parity.** Before the switch, record two baselines:
   - **Fixtures:** compile Bob and Toki from their fixtures (`build.json` and rows), and Bjorn and Dyp from
     rows built from their exports' definitions with no custom data.
   - **Live:** read the Sheet Data pages of the four real sheets from Notion (read only) and save them.

   After switching to dnd-core, compile again. Both baselines must come out identical except for the changes
   the rule order requires (see Decisions). **Before the sheets switch, Ian sees a list of every number that
   changes on each sheet, each with its rule, and approves it.** All unit tests (250) and browser tests (76 as of 2026-11-30)
   pass. Math parity (next) compares numbers before `custom` fixes, because `characterView` has none.
   *(Clyde's call, from the builder check.)*
2. **Math parity.** For each fixture, every number in `characterView`'s stats must match what the sheet showed
   before the switch: saves, skills, initiative, AC, spell DC and attack. The exceptions are the changes on
   Ian's approved list (check 1). Passive scores are new; they're
   checked against D&D Beyond (next step).
3. **Against D&D Beyond.** For the three Brackenwall characters, Ian compares one `characterView` printout
   with the characters' D&D Beyond pages. Each difference is one of three things: a rules correction (it shows
   its rule), a dnd-core bug to fix, or a D&D Beyond gap Ian wants added to the corrections list.
   Tests show the code does what was meant; only Ian's real characters show whether it's right.
4. dnd-core's own tests: the moved tests, plus tests for each new function, using sample exports from both
   repos.

## Order of work

1. Create `Fryymann/dnd-core`. Move the parser, checks, text and spell modules with their tests. Add the math
   module and `characterView`. Tag `v0.1.0`.
2. Switch dnd-sheets to the package. Delete the moved files, inline the math into the build, and run parity
   checks 1 and 2.
3. Hand off to Wren through Juno Comms: the package, its version, `characterView`'s output, and what Ian
   wants in the party view.
4. Ian's check against D&D Beyond (3).

## Left to the builder

File layout inside dnd-core, function names other than `parseExport` and `characterView`, the test runner
(`node --test` matches both repos), the README, and how sample exports are trimmed for fixtures.
