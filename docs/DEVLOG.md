# Devlog: dnd-sheets

D&D 2024 character sheets backed by Notion. Newest entry first. Dates are `America/Los_Angeles`.

Live sheets: [Bob](https://claude.ai/artifact/AoYHLFQrEP1cGD9vFGwWYp) · [Toki](https://claude.ai/artifact/G2CoeX5f4NQwrdrHdhWTXw) · [Bjorn](https://claude.ai/artifact/5SKf8vS1FxxEYm8FvQBfnN)

---

## 2026-11-08: Bjorn synced, first live run of the sync (Clyde)

- **Notion schema and re-hash applied** with Ian's OK: `setup-notion.mjs` (additions only, `notion-ids.json`
  unchanged), then `rehash-rows.mjs` (159 checked, 28 rewritten, 0 skipped). Toki and Bob re-plan clean.
- **Bjorn** (Wizard 13, Order of Scribes): matched by DDB ID; slug `bjorn`; 143 rows created, 5 spells gained Wizard in
  `Classes`; no near-matches, changed rows or conflicts. 34 Sheet Support values (3 Module candidate, 8 Resource,
  23 Nothing needed). Compiled: 93 entries, 0 warnings. Report: `docs/imports/2026-11-08-bjorn.md`.
- **Matches-DDB found three engine gaps, fixed** (Ian: DDB doesn't wire every item into its formulas; that is our job):
  item spell bonuses (`spellcasting.attackBonus` / `dcBonus`, sheet adds them), `defenses` from DDB modifiers (was
  always empty), and free casts from feat, species or background spells (`<spell>-free` resource, `spell.free`).
  All additive to `sheet-data/1`. Toki (free Healing Word, his aura immunity) and Dyp (free Faerie Fire and Darkness,
  poison resistance) pick these up on their next sync; Toki's carried `defenses` fix still wins.
- **Bjorn's Bloodwell Vial** (DM ruling: adjusted for a wizard) is two `custom.fixes`: DC 20 / +13.
- **Dyp** (Rogue 10 Soulknife / Warlock 8 Fiend): slug `dyp`; 112 rows created; Weapon Mastery linked to Toki's Paladin
  row, 2014 Web and Fabricate linked to the 2024 rows, all three keeping the stored definition. 70 Sheet Support values.
  Matches-DDB fixes: a later class's `availableToMulticlass:false` traits dropped (his Warlock saves; Bob loses the
  Artificer INT save on his next sync), `saveBonuses` compiled, senses deduplicated, ability-based limited uses
  (Dark One's Own Luck 5; Bob's Tinker's Magic, Toki's Death Coil pool on their next sync).
- **Planner:** several same-name rows with the same legacy flag now get no recommendation (it had offered Bob's
  Fighter Weapon Mastery for Dyp's Rogue one).
- **Open, next design:** no weapon attacks and few class actions for characters synced from DDB alone.
- **Bjorn's spellbook cleaned** with Ian (cook concept, damage-swap palette kept at 1st-4th): 92 to 69 spells, re-synced
  (`docs/imports/2026-11-09-bjorn.md`). His sheet is published (link above).
- **Fixes found on the live sheet:** senses compile to `{name, ft}` (the Senses box showed "undefined"), and a spell
  row with no Default Intent gets one from DDB's spell tags plus its damage modifiers (Bjorn had 67 of 71 entries
  untagged). A row's Default Intent still wins.

### What was built

- **A `ddb-sync` skill** (`.claude/skills/ddb-sync/SKILL.md`) that takes an export from plan to compiled Sheet Data,
  and three guides in `docs/guides/`: `ddb-export.md`, `sync-rules.md`, `feature-review.md`. The skill points at the
  guides and does not restate their rules.
- **Planner and apply**: `scripts/sync-plan.mjs` (read-only), `scripts/new-character.mjs`, `scripts/sync-apply.mjs`
  (`--dry-run` first), `sync-decisions/1` files, `scripts/rehash-rows.mjs` (one-time).
- **Parser**: 2024 multiclass slot math, Pact Magic (`ddb.pact`, `spellcasting.pact`), locked features
  (`ddb.lockedFeatures`, Sheet Data `locked`), creatures, class spells attributed by `componentId`.
- **Notion**: `DDB Aliases`, `Sync Decisions`, `Sheet Support` (Features, Feats) and `Locked Features` (Characters).

### Decisions worth remembering

- **Identity is the DDB ID** from the `DnD Beyond` URL. Names only suggest.
- **Hash ignores per-character fields** (`VOLATILE_FIELDS`, today only `prerequisites`), or War Caster would flip between
  Bjorn's and Dyp's exports.
- **Near-matches are scoped** to the same parent row, so every class's "Ability Score Improvement" is not a duplicate.
  The level must match too only where the parent already has more than one row of that name (ASI 4/8/12/16); a parent
  with one row of the name is asked about at any level, so a re-release that moved a feature is not a silent new row.
- **An accept records `superseded`** with the row's earlier hash, so the character whose export brought the old
  definition is not asked again (the final review found the question reopening for the other character).
- **Prepared spells are out of scope**; the Wizard spellbook is a module candidate.
- **Run files live in `.superpowers/sdd/ddb-sync-runs/`** (git-ignored), not a session scratchpad.

### Gotchas

- **`pactMagic[].available` is 0** too: the fifth export lie (`suspect-pactmagic`).
- **Warlock levels never pool** into the multiclass table; Rogue 10 (Soulknife) / Warlock 8 has no regular slots.
- **A link records a decline** of the export's hash when the row's definition differs and `acceptChanged` does not name
  the key. Ask the two questions together.
- **Changed and near-match plan entries carry `hash`**, the export definition's `hashOf`, which `acceptChanged` /
  `declineChanged` need.
- **Portal Leap is not a module yet**: Bob has only the hand-made `act:portal-jump` entry.
- **`pages.retrieve` truncates relations at 25 ids**, so the importer rewrites a long relation on every import (see
  sync-rules section 11). Notion also rejects a relation write of more than 100 ids; the importer refuses those.

### Next

Before Toki and Bob go through the skill:

- Show AC in the plan's numbers (it is in the "matches DDB" table only).
- Flag removals that touch `custom.fixes` or module config as conflicts (today only overrides and saved plays are).
- Key conflict answers by more than the entry key, so an old answer cannot cover a new, different conflict.
- Fetch long relations in full (or skip the compare) instead of relying on the 25-id `pages.retrieve` value.

---

## 2026-11-07 / 08: from prototype to a system (Clyde)

### Where it started

Claude-Skylinks handed over two working single-file prototypes (Bob v7, Toki v10) built on the Skylinks account,
with a recreation guide. The first goal was to rebuild Bob's sheet in a fresh repo. Once that worked, Ian set a
bigger goal: one core sheet with a shared data shape, rules data in Notion databases, and sheets for his friends
as well as his own characters.

### What shipped

- **Bob's v7 sheet in the repo** with its per-character values moved into `characters/bob.json`, republished at the
  same link. Playwright tests with Notion mocked.
- **Design and plan**: `docs/superpowers/specs/2026-11-07-notion-sheet-data-design.md`,
  `docs/superpowers/plans/2026-11-07-notion-sheet-data.md`. Ian approved both.
- **Phase 1, 13 tasks**, executed inline with a ledger (`docs/imports/phase1-ledger.md`):
  - Notion client: an internal-integration token in `.env`, 3 requests/s throttle, and retries. 5xx errors are
    retried only for reads.
  - Fenced-JSON page I/O, chunked to Notion's limits, with a 190,000-character cap. A 147 KB block was measured
    arriving whole through `notion-fetch`.
  - **D&D: Game Data** in Notion: Spells, Rules Items, Classes, Subclasses, Features, Species, Feats, Backgrounds.
    New relations on D&D Characters, and a Rules Item relation on Items & Artifacts.
  - DDB export parser, with checks for the export's four misleading fields.
  - Importer: rows are upserted on DDB `definitionKey`. Character Build keeps a `ddb` half (replaced on import) and
    a `custom` half (never touched). Re-running an import writes nothing.
  - Prototype migration: hand tags become row defaults, with per-character overrides, extra entries, fixes and
    modules.
  - Compiler to `sheet-data/1` (`docs/sheet-data.md`, `schema/`), with warnings for orphaned overrides, stale fixes
    and duplicate keys.
  - The engine reads only Sheet Data, through a store: Notion live, or embedded data plus browser storage.
  - Modules: Atlas and Tinker (Bob), Mounts and Dragon Rider (Toki). See `docs/modules.md`.
  - Standalone friend sheets with on-device edits and an "Export my changes" button. `merge-edits` folds the file
    back into Notion, deciding play by play with build-time hashes and listing every decision.
- **Final review** by a fresh reviewer: verdict "with fixes", no critical findings. Six fixes, each with a test
  written to fail first: retries on writes, orphan keys taken from the compiler, the friend-play merge, stale-fix
  warnings, duplicate keys, and attack timing edits. Nine minor items deferred (listed in the ledger).
- **Live**: Toki (level 15) and Bob (Fighter 2 / Artificer 3) imported from Nov 8 exports. 66 row defaults
  migrated. Both compiled and published. The parity test matches the prototypes on every number.
- **Uncastable spells hidden**: a leveled spell with no slot of its level (and no free cast) is hidden, and the
  Spells tab names it. Bob's Blackrazor Haste stays hidden until he has 3rd-level slots (Ian's call).

### Decisions worth remembering

- **Compile, don't assemble in the browser.** Each connector call takes about a second, so a sheet reads one
  Sheet Data page (plus Live State and Saved Plays). The cost: Notion edits appear after a recompile.
- **Friends get self-contained pages.** Notion stays private and friends have no claude.ai account. Their state
  stays on their device; edits come back as a file.
- **Defaults on rows, overrides on characters.** Faerie Fire is Buff and Reveal for everyone; a character can add to
  or replace that.
- **Prototype attacks are hand-made extra entries.** Deriving attacks from DDB weapons comes before Taz's sheet.
- **Fixes target compiled paths** and record `ddbWas`, so a level-up re-import warns instead of silently keeping
  old numbers.

### Gotchas

- **DDB exports have four misleading fields:**
  - Chosen ability increases and proficiencies have `isGranted: false` but still apply.
  - `spellSlots[].available` is 0; read the class table instead.
  - `prepared` is always false.
  - Magic weapon bonuses are in `grantedModifiers`, not the name.
- **Subclass features** are in `classes[].classFeatures` where `classId` matches the subclass. The subclass's own
  `classFeatures` are keyless summaries.
- **Check the date inside an export file.** Toki's row had an Aug 13 export, not the Nov 5 one the handoff named.
- **Exports can arrive in unexpected places.** The Nov 8 exports were saved over `characters/*.json`. They were moved
  to `tests/fixtures/ddb/` and the configs restored from git.
- **This machine's tool layer turns `backslash-u escapes (U+2028)` and doubled backslashes into real characters** in heredocs and some
  writes. Use the Edit tool or build the characters from char codes (`scriptJson` in `scripts/build.mjs`).
- **Serve test pages as `text/html; charset=utf-8`.** Without it the browser decodes UTF-8 as Windows-1252, and ▸
  becomes "â–¸". That cost an hour of parity debugging.
- **A Windows Node crash** (`UV_HANDLE_CLOSING`) after `process.exit` with a fetch still open: let scripts end
  naturally.

### Next

- Ian plays a session on the new sheets; then archive the prototype Build Data, Rules Text and Extras pages.
- Ian reviews the 66 row defaults (`docs/imports/migration-review.md`) and ticks Reviewed.
- Noti updates the playbook and handoff pages (Comms thread "Noti: D&D character sheets have a new structure").
- Phase 2: derive attacks from DDB weapons, then Taz's standalone sheet, then campaign data in sheets.
