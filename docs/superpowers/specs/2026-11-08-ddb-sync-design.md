# DDB sync: a guided import skill, its guide docs, and the feature-review hand-off

Date: 2026-11-08. Status: approved by Ian, 2026-11-08. Author: Clyde, from a design conversation with Ian.

Calls marked **(Clyde's call)** were not discussed with Ian; everything else he decided or confirmed.

## 1. Intent

Ian exports characters from D&D Beyond (DDB) and wants each export to flow into the Notion-backed sheet system
without hand work. Today `scripts/import.mjs` does the mechanical half for a character that is already set up (upsert
game-data rows by DDB Key, replace the Character Build's `ddb` half, report export checks and orphans). What is
missing is everything a person currently has to think about:

- what actually changed since last time (a level-up, new spells, new items);
- whether something "new" is really a variant of a row that already exists;
- conflicts between the export and what the player, DM or story set by hand;
- setting up a character the system has never seen;
- noticing that a new feature deserves sheet support (a resource, a per-turn pool, a module).

This project adds a **guided sync**: an interactive skill, used in Claude Code, that reads an export, compares it
with Notion, explains what it found, writes the clear changes, asks Ian about the rest, compiles, and hands new
features to a separate review. **Guide docs** record how to read DDB exports and the rules the skill follows, so a
person or a future agent can do or check the same work. Bjorn and Dyp, whose Nov 8 exports are in
`scratch/character_export_dumps/`, are the first real runs and shape the skill.

## 2. Goals, non-goals, anti-goals

### Goals

1. A project skill that takes one export file and carries it all the way to a compiled Sheet Data page, talking
   Ian through it: what it found, what it wrote, what it needs him to decide.
2. A comparison step that produces a plain-language change summary for the character and a precise list of
   proposed Notion writes, before anything is written.
3. Duplicate defence: no second Characters row for an existing character, and no new game-data row that is a
   variant of an existing one without Ian's say.
4. First-time setup for a character that has a Characters row but no config or sheet pages yet.
5. Guide docs: how to read a `dndbeyond-character-v5` export (including the known lies), the sync rules, and the
   feature-review process.
6. A feature-review hand-off: new features are triaged into "nothing needed", "resource", "per-turn pool" or
   "module candidate", recorded once per feature for every character, and listed for Ian.
7. Bjorn and Dyp imported, compiled and **matching DDB** (Ian's bar): every number on the compiled sheet agrees with
   the character's DDB sheet, and each mismatch is either fixed or recorded as Ian's decision (section 6.7).
8. **Pact Magic done properly, for every Warlock** including multiclass ones (Ian's call: it is a core Warlock
   feature). See 6.5.
9. **Game data takes everything the export carries** (Ian's call), whether or not the character can use it yet:
   the export lists class and subclass features up to level 20, so all of them become rows. Features the character
   has not reached are linked as **locked**, with the condition that unlocks them, and the sheet tucks them away
   (6.6).

### Non-goals

- Designing or building any new resource type or module (Cunning Strike, Soulknife dice, Bjorn's creatures). The
  review only lists candidates; each one Ian picks goes through its own design and plan.
- Changing what an existing Sheet Data field means (that needs `sheet-data/2`). Adding fields is in scope: Pact
  Magic and locked features add fields to `sheet-data/1` and the sheet engine reads them.
- Deriving attacks from DDB weapons (already planned as phase 2 of the sheet project).
- Publishing artifacts or friend sheets. The skill compiles; building and publishing a sheet stays a separate,
  explicitly approved step.
- Notion custom agents (see 9.2): not part of this build.
- **Prepared spells and the Wizard spellbook** (Ian's call). The sync does not try to work out what is prepared;
  that is character data, managed by players from the sheet. The Wizard's spellbook has several layers and needs its
  own design. Until then a prepared caster's sheet lists every spell it has, and this is not counted as a DDB
  mismatch. The spellbook is recorded as a feature-review module candidate.

### Anti-goals (would make this a failure even if it works)

- **Duplication.** A second row for a character because of a name nuance ("Dyp" vs "Dyp Schitt"). Databases
  bloated with slight variants of the same thing. A feature duplicated because DDB updated or upgraded it.
- **Overwriting intent.** Silently changing anything the player or DM set on purpose: Character Build `custom`, a
  row's `## Sheet defaults`, its **Reviewed** checkbox, or a story adjustment.
- **Rewriting shared rows to fit one character.** Game-data rows are reference data shared by every character.

## 3. Principles (Ian's rules)

1. **Rows are shared reference data; a character's level only picks which rows apply.** A level-up adds relations;
   it never edits a shared row. Features that improve at later levels and that DDB models as separate definitions
   (Fighter Extra Attack at 5, Two Extra Attacks at 11, Three at 17) stay separate rows, so a Fighter 6 and a
   Fighter 17 both work. Features that scale inside one definition (cantrip dice; Sneak Attack dice from the class
   table) stay one row, carrying the whole progression; the compiler picks the tier from the character's level.
2. **Clear changes are written without asking.** New game-data rows with no near-match, new or removed relations on
   the character (level-ups, new spells, new items), and the Character Build `ddb` half. DDB limits what users can
   customise, so exports are trusted as the record of what the character has.
3. **Custom data is intentional.** Anything set in the sheets or Notion by hand came from the player or the DM.
4. **Rules usually win, but conflicts need Ian's eyes first,** because story events sometimes need manual
   adjustment in DDB. The skill never resolves a conflict on its own.

## 4. What the skill does

The skill is a project skill in the repo, `.claude/skills/ddb-sync/SKILL.md` **(Clyde's call: project-scoped so it
travels with the code it drives)**. It is invoked with an export path, e.g. "sync
`scratch/character_export_dumps/dndbeyond-dyp-schitt-140036878-20261108.json`".

Flow:

1. **Read and identify.** Parse the envelope (`source` must be `dndbeyond-character-v5`; read `exportedAt`, and say
   it out loud, since exports have arrived stale before). Identify the character by DDB character ID
   (`envelope.characterId`), matched against the Characters database's `DnD Beyond` URL
   (`https://www.dndbeyond.com/characters/<id>`). Name is a fallback hint only, never a match key.
   - Exactly one row matches: that is the character.
   - No row matches by ID but a name is similar: ask Ian whether it is that row (and then set its `DnD Beyond`
     URL). Do not create a row.
   - Nothing matches at all: ask before creating a Characters row; creating one is a one-time decision
     **(Clyde's call)**.
2. **Set up if new.** If no `characters/<slug>.json` exists for the matched row, propose a slug and create the
   config, the Character Build page, Live State and Saved Plays pages, and record their ids (see 6.1).
3. **Plan (dry run).** Build a sync plan without writing anything (section 5): the character change summary, the
   proposed row creates, near-matches, changed definitions, conflicts, and feature-review candidates.
4. **Report and ask.** Tell Ian, in plain language, what changed for the character and what will be written. Ask
   about every near-match, changed definition and conflict, one decision at a time, with a recommended answer.
5. **Write.** Apply the clear changes plus Ian's decisions, through the existing importer, and record the decisions
   (6.3) so the next sync does not ask again.
6. **Compile and check.** Run `node scripts/compile.mjs <slug>`, report entries and warnings, and run
   `npm run test:unit` (and `npm test` when sheet code changed).
7. **Hand off.** List the feature-review candidates (section 7) and write the import report to
   `docs/imports/<date>-<slug>.md`, as the importer already does, extended with the sync plan and Ian's decisions.

The skill's messages narrate as it goes ("Reading Dyp's export from Nov 8... Found the Characters row by DDB ID.
Rogue 10 / Warlock 8, same as Notion; 3 new spells...").

## 5. The sync plan

A script, `scripts/sync-plan.mjs <export.json>` **(Clyde's call on name and split)**, produces the plan as JSON plus
a readable summary. The skill reads it; the importer applies it. Keeping the plan in code (not in the skill's
prose) means it is tested and repeatable.

### 5.1 Character change summary

Compared against the current Character Build `ddb` half (empty for a new character):

- identity: level, classes and subclasses, species, background;
- added and removed: features (with the level they come from), feats, spells (with source: class, race, feat,
  item), items, creatures;
- numbers: HP max, ability scores, AC, slots.

Removals are reported plainly. A removal that touches something with a `custom` override, fix or saved play is a
conflict (5.4).

### 5.2 New rows and near-matches

For each definition whose DDB Key has no row in its database:

- Compare it with the database's existing rows by **normalised name**: lowercase, punctuation and whitespace
  collapsed, trailing source tags such as "(TCoE)" or "- Baldur's Gate" removed.
- **Scope the comparison to the same parent (Clyde's call).** Generic names repeat legitimately: every class has
  "Spellcasting" and "Ability Score Improvement", every species has "Size", "Speed" and "Darkvision". So a class,
  subclass or species feature is only compared with features of the **same** class, subclass or species (which
  catches a 2014 and a 2024 version of one class's feature, not Wizard Spellcasting against Artificer
  Spellcasting). Feats, spells, items, backgrounds, species, classes and subclasses are compared database-wide.
- Within one export, definitions are merged only by DDB Key, never by name or alias (Dyp's Rogue and Warlock
  "Ability Score Improvement" stay two rows).
- The rows already in Notion contain at least one existing duplicate: two non-legacy **Alert** feats with different
  keys (from Bob and Toki). The first run reports existing same-database name collisions once, as a cleanup list
  for Ian; it does not merge them.
- No candidate: a clear new row, written without asking.
- A candidate with the same legacy flag: a near-match. Ask; the recommended answer is **link to the existing row**.
- A candidate whose legacy flag differs (a 2014 and a 2024 version): ask with **no** recommended answer, since the
  two versions often play differently **(Clyde's call)**.

"Link to the existing row" means the character's relation points at the existing row, and the new DDB Key is added
to that row's `DDB Aliases` (6.2) so every later import resolves it silently. "Keep separate" creates the row and
records the decision so the pair is not asked about again.

Feats and species options that DDB repeats in several places in one export (for example a feat granted by an
option and listed again under feats) are merged within the export before comparison; the parser already
de-duplicates by key, and the plan does the same by alias.

### 5.3 Changed definitions

An existing row whose DDB Hash differs from the export's definition is a shared-row change. The plan shows a short
diff (which fields changed, old and new text for descriptions trimmed to the changed part). Ask before updating,
since every character using that row sees the change. If Ian says no, record it so the same hash is not asked about
again.

**Per-character noise (Clyde's call).** The same DDB key can arrive with different raw definitions from different
characters: War Caster has one key in Bjorn's and Dyp's exports, but different `prerequisites`. Hashing the raw
definition would make the shared row flip on every alternating sync. The hash is therefore taken over a normalised
definition that leaves out fields found to vary by character for the same key. The builder determines that field
list by comparing same-key definitions across the six fixture exports, and tests it. Changing the hash rule
re-hashes every existing row once, as a migration that writes the new hash without flagging anything as changed.
When Ian accepts a changed definition, the accepted hash is recorded alongside the declined ones, so neither
character's export reopens the question.

### 5.4 Conflicts

Anything where the export disagrees with hand work or with the rules:

- **Stale fixes:** a `custom.fixes` entry whose recorded `ddbWas` no longer matches the export (the compiler
  already warns about these).
- **Orphans:** `custom` overrides and saved-play steps whose entry keys will no longer exist (the importer already
  lists these).
- **Removals** of anything that has an override, fix, module config or saved play.
- **Rules anomalies:** counts that do not fit the class and level (slots, feat count against ASI levels, spells
  known or prepared), missing subclass at the level one is chosen, legacy content on a 2024 character. These are
  reported as questions, not fixes; Ian decides whether it is a story adjustment. **(Clyde's call:)** the plan script
  reports only the mechanical facts it already has (level per class, ASI levels taken, slot table, legacy flags,
  counts). Judging them against the 2024 rules is the skill's job, guided by a checklist in `sync-rules.md`, and its
  findings are labelled as judgment in the report. No class-rules module is written in this project.

Each conflict is asked with: what the export says, what Notion has, what the rules say when relevant, and a
recommendation. Ian's answer is recorded (6.3).

### 5.5 Feature-review candidates

Features new to the system (rows created in this sync) and features new to this character whose row has no review
status yet (section 7).

## 6. Data changes

All are additions; nothing existing changes meaning.

### 6.1 Character config and pages

`characters/<slug>.json` keeps its current shape. For a new character the skill fills `slug`, `name` (from the
export), `title`, `mode: "live"`, `modules: []`, and `notion.{character, characterBuild, state, plays, sheetData}`.
`artifact` stays empty until a sheet is published. Live State starts as an empty state document and Saved Plays as
`{schema: "sheet-plays/1", plays: []}`; the builder should match what the existing characters' pages contain.

### 6.2 `DDB Aliases` on every game-data database

A rich-text property holding extra DDB Keys that resolve to this row. The importer, compiler and plan look rows up
by `DDB Key` **or** any alias. Adding a property to the Notion schema is an addition and is part of this project.

### 6.3 Sync decisions

Ian's answers to near-matches, changed definitions and conflicts are stored so they are not asked twice:

- near-match "link" → the alias on the row (6.2);
- near-match "keep separate", declined definition updates (with the hash declined) and conflict answers → a
  `syncDecisions` list in Character Build `custom`, or, for decisions about shared rows rather than one character,
  a `## Sync decisions` block on the row page **(Clyde's call on placement)**. Neither is touched by imports. The
  importer's guarantee that it never writes `custom` stays true: decisions are written by the skill on Ian's answer,
  not by the import step.

### 6.4 Feature review status

A select property `Sheet Support` on the Features database (and Feats, since feats can need trackers too):
`Unreviewed` (default for new rows), `Nothing needed`, `Resource`, `Per-turn pool`, `Module candidate`, `Module
built`. One review per feature serves every character who has it.

### 6.5 Pact Magic

Found by the builder check: for Dyp the parser returns regular slots `[4,3,3,3,2,1]`. It counts Rogue 10
(Soulknife, which casts no spells) as a one-third caster and Warlock 8 as a full caster, then pools them. By the
2024 rules Dyp has **no** regular slots and **2 Pact Magic slots of 4th level** that return on a Short Rest. The
export's `pactMagic[].available` is 0, the same lie as `spellSlots[].available`.

Required behaviour:

- **Multiclass slot math follows the 2024 rules.** Warlock levels never count toward the multiclass Spellcasting
  table. Only subclasses that actually cast count as one-third casters (Eldritch Knight, Arcane Trickster), not
  every subclass of a non-caster class. Half casters (Paladin, Ranger, Artificer per its own rule) keep their rules.
  The existing Toki and Bob numbers must not change (the parity test guards this).
- **Pact slots come from the Warlock table** by Warlock level: count and slot level. They are read from the class
  table, not from `pactMagic[].available`; the import report notes the lie as a new export check
  (`suspect-pactmagic`), alongside the existing four.
- **Sheet Data gets an additive field** `spellcasting.pact: {count, level}`, absent for non-Warlocks
  **(Clyde's call on the name and shape)**. `docs/sheet-data.md` documents it. `spellcasting.slots` stays as it is
  (regular slots only).
- **The sheet tracks pact slots** as their own row that resets on a Short Rest (and a Long Rest). Spending one casts
  at the pact level. As in the rules, either kind of slot can cast any of the character's spells; the sheet offers
  pact slots for any spell of pact level or lower, and regular slots for Warlock spells.
- **The hide-uncastable rule counts pact slots.** A leveled spell is castable if a regular slot of its level or
  higher exists, or the pact level is at least the spell's level, or it has a free cast.
- **Live State** keeps spent pact slots in a new field; existing state without it reads as none spent.
- Mystic Arcanum (Warlock 11+) is out of scope until a character has it; the guide doc notes it **(Clyde's call)**.
- Tests: unit tests for the slot math (single-class Warlock, Warlock/Rogue, Warlock/Paladin, a full caster/Warlock
  mix, Eldritch Knight), and a sheet test for spending and resetting pact slots. `npm test` is in the loop.

### 6.6 Locked features

The export's `classes[].classFeatures` runs to level 20 for the character's class and chosen subclass; today the
parser drops anything above the class level. Ian's rule: build the game data from everything present, and give the
character an inactive link to what is locked, with a note saying what unlocks it. **(Clyde's calls on the shape:)**

- **Rows:** every class and subclass feature in the export becomes a row, at its required level, like any other.
- **Character Build `ddb`:** a new `lockedFeatures: [{key, unlock}]` list beside `features`. `unlock` is a short
  condition, e.g. "Rogue 11". It is generated for level locks; the same shape can later carry story unlocks with a
  free-text condition ("when the party reaches the Underdark"), which is why it is a note and not just a level.
- **Characters row:** a new `Locked Features` relation, so Notion shows what is coming without mixing it into
  `Features`.
- **Level-up:** a locked feature whose condition is now met moves from `lockedFeatures` to `features`, which is an
  ordinary added relation and is written without asking.
- **Sheet Data:** an additive top-level `locked: [{key, name, unlock, level}]` list. Locked features are not entries:
  they never appear in the action list, the planner or filters.
- **Sheet:** one collapsed "Coming later" group, closed by default and sorted by level, so a long list costs one line
  of space. The open/closed state is a per-viewer convenience.
- **Feature review** covers locked features too: triaging them ahead of time costs nothing and means a level-up
  rarely brings a surprise.

### 6.7 Matching DDB

The bar for Bjorn and Dyp. The skill builds a comparison table of the compiled sheet's numbers: HP max, AC,
initiative, speed, ability scores and modifiers, saving throws, skills and passive scores, proficiency bonus, spell
save DC and attack bonus per class, regular and pact slots, attacks (to hit and damage) and
resources with their maximums. Ian checks it against the DDB sheet (or supplies the DDB numbers), since the export
does not carry DDB's computed totals. Each mismatch is fixed in code or data, or recorded as Ian's decision in
`custom.syncDecisions` with a reason. Prepared spells are excluded (see non-goals). Mismatches already known: Dyp's
slots (6.5), and Dyp's class-group spells being labelled "Rogue" because the parser takes `classes[0]` (a parser bug, fixed by
attributing each class spell group to its own class).

## 7. Feature review hand-off

The sync does the triage; it does not design. For each candidate it proposes a `Sheet Support` value with a one-line
reason, and Ian confirms or changes it at the end of the run (a batch, not one question each). Candidates marked
`Resource`, `Per-turn pool` or `Module candidate` are listed in the import report with the characters who have
them. Turning one into sheet support is a separate design conversation and plan.

Triage heuristics, written up in the feature-review guide:

- **Nothing needed:** passive text, or something the entry list already shows well (a once-per-turn rider shown as
  an entry).
- **Resource:** a counted use that resets on a rest, matching the existing `resources` shape (ki/focus points,
  superiority dice, Channel Divinity).
- **Per-turn pool:** a quantity that refills each turn and is split between uses. The worked example is the Rogue's
  Cunning Strike: Sneak Attack dice are committed to effects and the rest go to damage, so the sheet must track dice
  per turn. Today's resources only reset on rests, so this needs a design decision.
- **Module candidate:** a feature that changes what the character can do depending on tracked state. Worked
  examples: Portal Leap (Bob, built as a module), and Toki's mount features, where being mounted is tracked and the
  mount's options for the turn are offered (`mounts`, `dragon-rider`).

Expected first candidates **(Clyde's guess from the exports, to confirm in the run):** Dyp's Cunning Strike
(per-turn pool) and Soulknife psionic energy dice; any Order of Scribes features that track state.

**Creatures (Clyde's call).** The parser does not read `character.creatures` yet. This project adds them to the
`ddb` half (name, type, stat-block reference) so the change summary shows them, and lists them in the import report
as review items. There is no Creatures database and no `Sheet Support` value for them; Bjorn's two Goats (one named
"Tom") are noted for a later mounts/companions design.

## 8. Guide docs

In `docs/guides/` **(Clyde's call)**, written for a person or an agent doing or checking a sync by hand:

1. **`ddb-export.md`: reading a DDB export.** The envelope, where each kind of thing lives (classes, subclass
   features via `classId`, race and feat options, class/race/item/feat spells, inventory and `grantedModifiers`,
   creatures, `definitionKey`), the four known lies (from `src/ddb/checks.mjs` and the devlog), and anything new
   Bjorn and Dyp teach us (multiclass, a Wizard's spellbook, a Warlock's pact slots, creatures).
2. **`sync-rules.md`: the rules.** Character identity by DDB ID; the shared-row principle with the Extra Attack and
   cantrip examples; what is written without asking; near-match, changed-definition and conflict handling; where
   decisions are stored; what is never touched.
3. **`feature-review.md`: the triage.** The `Sheet Support` values, the heuristics and worked examples from
   section 7, and how a candidate becomes a design.

The skill links to these rather than repeating them, so there is one copy of each rule.

## 9. Constraints and context

### 9.1 Existing constraints (from the repo)

- Notion is the source of truth. Never hand-edit Sheet Data or Live State. Imports replace only the Build `ddb`
  half and a row's DDB part.
- The sheet reads `sheet-data/1` only. Entry keys are name slugs used by Saved Plays and Live State; a rename keeps
  its key with `key` on the override.
- Intent tags are fixed (Damage, Control, Buff, Debuff, Protect, Heal, Move, Reveal, Utility); a new tag needs Ian.
- D&D 2024 rules; legacy content shows a "2014" chip.
- `npm run test:unit` and `npm test` pass before anything is published. The Notion token stays in `.env`.
- This machine's tool layer mangles `backslash-u` escapes and doubled backslashes in heredocs; write code with the
  Edit tool or script files.

### 9.2 Notion custom agents

Ian is open to cheap Notion custom agents helping. Out of scope for this build **(Clyde's call)**: the
judgment-heavy work (conflicts, near-matches) needs the repo, tests and conversation, and the mechanical work is
already code. The natural later fit is feature-review triage: an agent that watches for Features rows with `Sheet
Support = Unreviewed` and proposes a value. Revisit once the `Sheet Support` property exists and has a few dozen
reviewed rows to learn from.

### 9.3 Facts from recon (Nov 8)

- Characters rows already exist for both: "Bjorn Flabberhammer" (`DnD Beyond` …/143484152, Wizard 13, active duty)
  and "Dyp" (…/140036878, Rogue/Warlock 18, **retired**), each with no Feats or Spells relations yet. Neither has a
  config or Character Build. The exports name Dyp "Dyp Schitt": the ID match prevents a duplicate.
- Bjorn: Dwarf, Wizard 13 (Order of Scribes), background Guild Artisan - Baldur's Gate, 6 feats (Chef, Mage Slayer,
  Tough, War Caster, Fey Touched, Resilient), 91 class spells, 30 items, 2 creatures.
- Dyp: Elf, Rogue 10 (Soulknife) / Warlock 8 (Fiend Patron), background Faction Agent, 9 feats, 12 warlock spells
  plus race (5), class (10) and item (5) spells, 23 items. First multiclass caster and first Warlock in the system.

## 10. Left to the builder

- How the plan script and the importer share code (the plan should reuse `parseExport` and the importer's row
  lookups rather than re-implement them).
- The exact normalised-name function, as long as it is tested against the cases in 5.2 and against the existing
  rows (no false near-matches among the rows already imported for Toki and Bob).
- The format of the readable summary and the extended import report.
- Test fixtures: Bjorn's and Dyp's exports belong in `tests/fixtures/ddb/` like the others.
- Order of work, as long as Bjorn and Dyp go through the finished skill rather than a one-off script.
