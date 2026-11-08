# Sync rules

The rules the DDB sync follows, for a person or an agent doing or checking a sync by hand. They come from the design
(`docs/superpowers/specs/2026-11-08-ddb-sync-design.md`) and are enforced by `src/sync/` and `src/import/`. How to read
the export itself is in [ddb-export.md](ddb-export.md); how new features are triaged is in
[feature-review.md](feature-review.md).

## 1. Identity: DDB ID only

- A character is the Characters row whose `DnD Beyond` URL holds the export's `characterId`
  (`src/sync/identify.mjs`). Two rows with one ID is an error: merge them first.
- A name is only a hint. If no row has the ID but a name is similar, ask Ian whether it is that row; if yes, set the
  row's `DnD Beyond` URL and run again. Never create a row on a name match.
- If nothing matches, ask before creating a Characters row. Creating one is a one-time decision. On Ian's yes, add a
  row to the Characters database through the Notion connector with `Name` set to the export's name and `DnD Beyond`
  set to `https://www.dndbeyond.com/characters/<characterId>`, then run `new-character.mjs` and re-plan to confirm the
  ID match.
- A character with a row but no `characters/<slug>.json` is new: run `node scripts/new-character.mjs <slug>
  <characterPageId>` (it makes the config plus the Live State and Saved Plays pages). The Character Build page is made
  by the first apply.

## 2. Shared rows

Game-data rows (spells, items, classes, subclasses, features, species, feats, backgrounds) are reference data shared
by every character. A character's level only chooses which rows apply.

- A level-up adds relations. It never edits a shared row.
- Features DDB models as separate definitions stay separate rows: Fighter Extra Attack (5), Two Extra Attacks (11),
  Three (17). A Fighter 6 and a Fighter 17 both work.
- Features that scale inside one definition stay one row carrying the whole progression: cantrip dice, Sneak Attack
  dice. The compiler picks the tier from the character's level.
- Never rewrite a row to suit one character. Per-character changes go in Character Build `custom` (overrides,
  `extraEntries`, `fixes`), and a row's defaults go in its `## Sheet defaults` block.

## 3. Write policy

1. **Clear changes are written without asking:** new rows with no near-match, added or removed relations on the
   character (level-ups, spells, items), locked features that unlock, and the Character Build `ddb` half. DDB limits
   what players can customise, so the export is the record of what the character has.
2. **Custom data is intentional.** Character Build `custom`, a row's `## Sheet defaults` block and its **Reviewed**
   checkbox came from the player or the DM. Nothing automated overwrites them.
3. **Conflicts need Ian's eyes.** Rules usually win, but story events sometimes need a manual adjustment in DDB. Never
   resolve a conflict silently.

Never hand-edit a Sheet Data page or Live State (the sheet auto-saves Live State and a hand edit races with it). Never
publish an artifact without Ian's explicit OK.

## 4. Near-matches

A definition whose DDB Key (or alias) has no row is compared by `normName` (`src/sync/names.mjs`) with the rows of
its database.

- `normName` lowercases, removes apostrophes, collapses punctuation, strips a leading "<n>: ", a trailing " - Source"
  and a trailing source-like tag (an abbreviation with two or more capitals and no spaces such as "(TCoE)", a year,
  or "(legacy)"). A variant tag stays: "Spell Scroll (Level 3)" is not "Spell Scroll".
- Features of a class, subclass or species are compared only with features of the **same parent row.** Every class
  has Spellcasting and Ability Score Improvement; those are not duplicates. The **level** must match too (when both
  are known) only where the parent row already has more than one row of that normalised name, as with Ability Score
  Improvement at 4, 8, 12 and 16. Where the parent has one row of the name, the level is ignored, so a re-release that
  moved a feature to another level is still asked about. Other databases are compared database-wide.
- Within one export, definitions merge only by DDB Key, never by name. Dyp's Rogue and Warlock "Ability Score
  Improvement" stay two rows.
- No candidate: a clear new row. A candidate with the same legacy flag: ask, recommend **link**. Several candidates
  with the same legacy flag (Bob's Fighter and Toki's Paladin Weapon Mastery): the plan lists them all and recommends
  nothing; compare their text with the export's and recommend from that. A candidate whose
  legacy flag differs (2014 against 2024): ask with **no recommendation**, because the versions often play differently.

Answers go in the decisions file (section 7):

- **link** (`link: {ddbKey: existingRowPageId}`): the character points at the existing row, and the apply adds the DDB
  Key to that row's `DDB Aliases` so later imports resolve it without asking.
- **keep separate** (`separate: [{ddbKey, otherKey}]`): the new row is created, and the pair is recorded on the other
  row's `Sync Decisions` so it is not asked again.

## 5. Changed definitions

An existing row whose `DDB Hash` differs from the export's definition is a shared-row change: every character using the
row sees it. The importer holds the whole update until Ian says yes.

- The hash (`hashOf` in `src/import/rows.mjs`) leaves out `VOLATILE_FIELDS`, fields that vary by character for one
  key. Today that is only `prerequisites` (War Caster differs between Bjorn and Dyp). Add a field only on evidence
  from comparing same-key definitions across exports.
- Accept: `acceptChanged: [{ddbKey, hash}]`. Decline: `declineChanged: [{ddbKey, hash}]`. In both, `hash` is the export
  definition's hash, which the plan gives as `hash` on each `rows.changed` and `rows.nearMatch` entry (`hashOf(def.raw)`).
  An accepted or declined hash is recorded on the row, so neither character's export reopens the question. An accept
  also records the row's earlier hash as `superseded`: the character whose export brought the old definition is not
  asked again either, and its imports leave the accepted definition in place (held back, listed in its report).
- The importer refuses an `acceptChanged` hash that is not this export's definition: the decisions file is stale, so
  re-plan and answer again.
- A changed row whose definitions differ only in identity fields (`id`, `definitionKey`, `slug`, `sources`,
  `moreDetailsUrl`, `entityTypeId`) is listed with `identityOnly: true` and the plan says "rules text unchanged".
  Accepting it is usually safe; it is still Ian's call.
- A plan line marked "same definition; only the stored hash is old" means the row was hashed before the stable-hash
  rule. `node scripts/rehash-rows.mjs [--dry-run]` rewrites every row's hash once, flagging nothing as changed.
- **A link and its changed-definition question belong together.** Linking uses the row's stored definition, which
  may differ from this export's. If it differs and `acceptChanged` does not name the key, the apply records the
  export's hash as declined. So after Ian picks "link", re-plan with the decisions file so the changed row shows, and
  ask the accept/decline question in the same breath.

## 6. Conflicts

The plan reports these under Conflicts. Each is asked with what the export says, what Notion has, what the rules say
when relevant, and a recommendation.

- `stale-fix`: a `custom.fixes` entry whose recorded `ddbWas` no longer matches the export.
- `orphan`: a `custom` override or saved-play step whose entry key will no longer exist.
- `removed-with-custom`: something removed from the export that has an override or a saved play.
- `unreadable-sync-decisions`: a row this export touches has a `Sync Decisions` value that is not a JSON list, so its
  recorded answers cannot be read. This one is not answered in the decisions file: fix or clear the value in Notion
  and re-plan. The apply refuses decisions that would be recorded on such a row.

The answer is recorded as a `character` entry: `{kind: "conflict", key, answer, reason}`. The importer's guarantee that
it never writes `custom` holds: `scripts/sync-apply.mjs` appends to `custom.syncDecisions` only on Ian's answer
(`src/sync/record.mjs`) and changes nothing else in `custom`.

### Rules-anomaly checklist (judgment, not a script)

The plan's `facts` (`--out plan.json`) give the mechanical numbers: class levels, ASI levels taken, slots, pact, legacy
definitions and counts. The skill judges them against the 2024 rules and labels its findings as judgment in the
report. Each is a question to Ian (maybe a story adjustment), never a fix.

1. **Slots and pact by class levels.** Recompute from the slot rules in [ddb-export.md](ddb-export.md). Regular slots
   should match `facts.slots`; a Warlock should have pact slots matching its level and no Warlock levels in the pool.
2. **ASI count against ASI levels.** Count the Ability Score Improvement features and feats chosen in place of them
   against the class's ASI levels at the character's class levels (2024 class tables): most classes 4, 8, 12, 16;
   Fighter 4, 6, 8, 12, 14, 16; Rogue 4, 8, 10, 12, 16. Level 19 is the Epic Boon feat for every class, not an ASI;
   count it separately. More feats or increases than levels allow, or fewer, is a question.
3. **Subclass chosen by its level.** A class past its subclass level (3 for most) with no subclass is a question.
4. **Legacy content on a 2024 character.** Each entry in `facts.legacyKeys` is 2014 content. Ask whether it is
   intended; the sheet shows a "2014" chip either way.
5. **Spell counts.** Spells known against the class's table, where the class has one. Prepared spells are out of
   scope.

## 7. The decisions file

`sync-decisions/1`, validated by `src/sync/record.mjs`. The skill writes it to
`.superpowers/sdd/ddb-sync-runs/<date>-<slug>-decisions.json`; `scripts/sync-plan.mjs --decisions` and
`scripts/sync-apply.mjs` read it. These are refused before anything is written, each listed:

- a key that matches nothing;
- a `link` for a key that already belongs (as DDB Key or alias) to a row other than the link's target;
- answers that would be recorded on a row whose `Sync Decisions` is not a JSON list;
- an `acceptChanged` hash that is not the export's (see section 5).

`scripts/sync-apply.mjs` also refuses, before any write, when Notion lacks the properties the sync writes
(`DDB Aliases` and `Sync Decisions` on every game-data database, `Sheet Support` on Features and Feats, `Locked
Features` on Characters): run `node scripts/setup-notion.mjs` first. And it refuses a character relation of more than
100 rows, which Notion would reject, naming the relation and the count.

```json
{
  "schema": "sync-decisions/1", "slug": "dyp",
  "link": { "<ddbKey>": "<existing row page id>" },
  "separate": [{ "ddbKey": "<new key>", "otherKey": "<existing row's key>" }],
  "acceptChanged": [{ "ddbKey": "<key>", "hash": "<export definition hash>" }],
  "declineChanged": [{ "ddbKey": "<key>", "hash": "<export definition hash>" }],
  "review": { "<feature or feat ddbKey>": "Resource" },
  "character": [{ "kind": "conflict", "key": "<entry key>", "answer": "keep", "reason": "..." }]
}
```

- `review` values are the `Sheet Support` options (see [feature-review.md](feature-review.md)); keys must be Features or Feats.
- `character[].kind` is `conflict` or `ddb-mismatch` (a mismatch Ian accepts in the "matches DDB" table, section 8).
- Where answers end up: aliases and row `Sync Decisions` (entries `accepted`, `declined`, `superseded`, `separate`)
  on the game-data rows; `custom.syncDecisions` on the Character Build; `Sheet Support` on Features and Feats rows. Rows written by an
  import: `DDB Key`, `DDB Hash`, the DDB part of the row, and `Sheet Support: Unreviewed` on a new Feature or Feat. Never touched: `custom`, `## Sheet
  defaults`, **Reviewed**.
- Entry keys (`atk:`, `act:`, `spell:`, `feat:`, `item:`, `uni:`) are slugs of names; saved plays and Live State use
  them. To keep a key when a name changes, set `key` on the override.

## 8. After the compile: matching DDB

`node scripts/compile.mjs <slug>` writes Sheet Data. Then build a comparison table of the compiled sheet's numbers for
Ian to check against the DDB sheet (the export does not carry DDB's computed totals):

- HP max, AC, initiative, speed, proficiency bonus;
- ability scores and modifiers, saving throws, skills and passive scores;
- spell save DC and spell attack bonus per class;
- regular slots and pact slots (count and level);
- attacks (to hit and damage) and resources with their maximums.

DDB does not wire every item or feature into its own totals. The compile adds what DDB records as modifiers or limited
uses: spell attack and save DC bonuses (`spellcasting.attackBonus`, `dcBonus`; a `<class>-` bonus only for a class the
character has), bonuses to every saving throw (`saveBonuses`, named by the item), resistances and immunities
(`defenses`), and feat, species or background spells cast without a slot
(a `<spell>-free` resource and `spell.free`). So a sheet number above DDB's can be the correct one; check the rules.

Each mismatch is fixed in code or data, or recorded as Ian's decision (`character` entry of kind `ddb-mismatch`, with
a reason). Prepared spells are excluded: a prepared caster's sheet lists every spell it has, and that is not a
mismatch. Do not build or publish a sheet from this step without Ian's explicit OK.

## 9. Existing collisions

The plan lists rows that already share a normalised name within their scope (the repo has two non-legacy Alert feats,
from Bob and Toki), and any DDB key held by two rows. This is a cleanup list for Ian. Nothing is merged by the sync.
A pair recorded as kept separate (a `separate` entry on either row) is not listed. The import report repeats the list.

## 10. The import report

`scripts/sync-apply.mjs` writes `docs/imports/<date>-<slug>.md`: the plan, the row counts, shared rows held back,
export checks, orphans, and Ian's decisions by name (links, kept-separate pairs, accepted, declined and superseded
hashes, character answers), the feature-review values other than Nothing needed and Unreviewed with the character's
name, and the existing collisions. A second run on the same day (the skill's re-run after a `ddb-mismatch` answer)
appends a `## Re-run <time>` section instead of replacing the file. The plan also says how many of the character's
rows are still Unreviewed, so review items not offered this time are not lost.

## 11. Known behaviour, not yet fixed

- `pages.retrieve` returns at most 25 ids of a relation. The importer compares the character row's relations with
  that truncated value, so a character with more than 25 spells or features has those relations rewritten (with the
  full list) on every import. The write is correct; it is only not skipped.
- `scripts/import.mjs` is the unguided path: it does not check near-matches (it prints a warning saying so). Use the
  skill.
- Weapon attacks are not compiled from DDB, and a feature becomes an action entry only when its row has a Default
  Timing (DDB leaves `activation` empty on most 2024 class features). A character synced from DDB alone has correct
  numbers but few actions and no attacks; Toki's and Bob's came from hand-made prototype data. Needs its own design.
- Item spells with charges are not free casts (one shared pool).
- In the import report, a declined link is listed twice under "Changed definitions" (once plain, once "linked").
- Conflict answers are keyed by entry key only, so an answer about `act:x` also covers a later, different conflict on
  `act:x`.
