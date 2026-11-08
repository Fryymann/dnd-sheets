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
- Features of a class, subclass or species are compared only with features of the **same parent row and, when both
  levels are known, the same level.** Every class has Spellcasting and Ability Score Improvement; those are not
  duplicates. Other databases are compared database-wide.
- Within one export, definitions merge only by DDB Key, never by name. Dyp's Rogue and Warlock "Ability Score
  Improvement" stay two rows.
- No candidate: a clear new row. A candidate with the same legacy flag: ask, recommend **link**. A candidate whose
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
  An accepted or declined hash is recorded on the row, so neither character's export reopens the question.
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
   against the class's ASI levels at the character's class levels (most classes 4, 8, 12, 16, 19; Fighter also 6 and
   14; Rogue also 10). More feats or increases than levels allow, or fewer, is a question.
3. **Subclass chosen by its level.** A class past its subclass level (3 for most) with no subclass is a question.
4. **Legacy content on a 2024 character.** Each entry in `facts.legacyKeys` is 2014 content. Ask whether it is
   intended; the sheet shows a "2014" chip either way.
5. **Spell counts.** Spells known against the class's table, where the class has one. Prepared spells are out of
   scope.

## 7. The decisions file

`sync-decisions/1`, validated by `src/sync/record.mjs`. The skill writes it to
`.superpowers/sdd/ddb-sync-runs/<date>-<slug>-decisions.json`; `scripts/sync-plan.mjs --decisions` and
`scripts/sync-apply.mjs` read it. A key that matches nothing is refused before anything is written.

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
- Where answers end up: aliases and row `Sync Decisions` (entries `accepted`, `declined`, `separate`) on the game-data
  rows; `custom.syncDecisions` on the Character Build; `Sheet Support` on Features and Feats rows. Rows written by an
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

Each mismatch is fixed in code or data, or recorded as Ian's decision (`character` entry of kind `ddb-mismatch`, with
a reason). Prepared spells are excluded: a prepared caster's sheet lists every spell it has, and that is not a
mismatch. Do not build or publish a sheet from this step without Ian's explicit OK.

## 9. Existing collisions

The plan lists rows that already share a normalised name within their scope (the repo has two non-legacy Alert feats,
from Bob and Toki), and any DDB key held by two rows. This is a cleanup list for Ian. Nothing is merged by the sync.
