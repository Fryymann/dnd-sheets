# Notion-backed character sheets: data model, sheet data contract and core engine

Date: 2026-11-07. Status: draft for Ian's approval. Author: Clyde, from a design conversation with Ian.

Calls marked **(Clyde's call)** were not discussed with Ian; everything else he decided or confirmed.

## 1. Intent

Ian and his friends play D&D 2024 on D&D Beyond (DDB). DDB scatters what a character can do across tabs. The
prototype sheets for Toki (Paladin 15) and Bob (Fighter 2 / Artificer 3) fixed that: one list of everything the
character can do, filtered by **timing** and **intent**, with a turn planner and saved plays. But each prototype is a
separate 110–125 KB file with its data hand-built per character, so features have to be ported by hand and a new
character costs a full rebuild.

This project turns the prototypes into a system:

- **Notion is the single home for the data.** Rules data Ian has paid for on DDB (spells, items, classes, subclasses,
  features, species, feats, backgrounds) lives in shared game-data databases. Each character links to the rows it uses
  and keeps its own customizations.
- **Data and view are split by a contract.** A versioned *sheet data* shape sits between Notion and the sheet. The
  sheet's layout and features can change freely without touching how data is gathered, and the data model can change
  without breaking sheets, as long as the contract holds.
- **One core sheet engine** serves every character. Character-specific panels and trackers are code modules that a
  character switches on.
- **Friends get sheets too.** Friends have no claude.ai account and Notion stays private, so their sheets are
  self-contained pages with the data baked in.

## 2. Goals, non-goals, anti-goals

### Goals (phase 1)

1. Game-data databases in Notion, filled from DDB character exports.
2. Toki and Bob consolidated onto the new structure: Characters rows linked to game data, per-character overrides,
   saved plays and live state.
3. A documented, versioned sheet data contract (`sheet-data/1`) and a compiler that produces it from Notion.
4. One core sheet engine with module slots. Toki's and Bob's character-specific features rebuilt as modules.
5. Two delivery modes from the same engine: **live** (reads and writes Notion; for Ian) and **standalone** (data
   baked in, state on the device, an "Export my changes" button; for friends). Phase 1 proves standalone with Toki or
   Bob; no friend sheet ships in phase 1.
6. Toki and Bob play at least as well as on their prototype sheets: same numbers, every saved play loads, no lost
   state.

### Non-goals (phase 1)

- Campaign data in sheets (NPCs, locations, party info). Phase 2+, and nothing here may block it.
- Bulk catalogue pulls from DDB (every spell Ian owns). Game data grows from exports for now.
- Sheets for Taz and other friends. That is the step after phase 1.
- Automating the import from the Chrome extension. Exports are downloaded by hand and handed to Clyde.

### Anti-goals (failure even if it technically works)

- Opening Notion to anyone outside Ian's account, including through a public endpoint.
- Changing the sheet layout requires reworking how data is gathered (or the reverse).
- A friend's edit is silently lost: on rebuild, on re-import, or because the thing it pointed at changed.
- A re-import silently overwrites Ian's hand-made tags, notes, plays or character-specific fixes.
- 2014 legacy and 2024 rules mixed without the sheet saying so.
- Numbers on a sheet that disagree with the real character without anyone being told. (The Toki prototype's devlog
  found four untrustworthy fields in DDB exports; they were caught only by comparing to the real sheet.)

## 3. Constraints

- **Rules:** D&D 2024 throughout (Magic action, weapon mastery, one slot spell per turn). DDB marks legacy content
  with `isLegacy`; carry that flag through.
- **Notion is private.** Nothing outside Ian's account reads Notion. Friends' sheets never call Notion.
- **Artifacts:** sheets publish as Claude artifacts on Ian's personal account. Live sheets reach Notion through the
  artifact `mcp` capability with the Notion connector (`notion-fetch`, `notion-update-page`), using the viewer's own
  connection, so live sheets only work for Ian. Every Notion call from a sheet takes about a second, so a sheet must
  load from a handful of pages, not dozens.
- **Source data:** the DDB character export from Ian's Chrome extension
  (`\\wsl.localhost\Ubuntu\home\ideans\data\projects\dnd\projects\chrome_extension`): an envelope
  `{exportedAt, source: "dndbeyond-character-v5", characterId, character}` where `character` is DDB's raw API payload.
  Each export embeds full definitions (with stable DDB ids, `definitionKey`, `sources`, `isLegacy`) for every spell,
  item, class, subclass, class feature, species, species trait, feat and background the character has.
- **Existing Notion:** the D&D Characters database already exists and is used by Noti's session pipeline (Session
  Logs, NPCs, Locations, Factions, Items & Artifacts, Campaigns). Don't break those relations or Noti's playbook.
  Items & Artifacts is the campaign record of story items and stays that way.
- **Intent vocabulary:** Damage, Control, Buff, Debuff, Protect, Heal, Move, Reveal, Utility. A new tag needs Ian's OK.
  Timing values: Attack, Action, Bonus Action, Reaction, Rider, Movement, Free, Passive, Other (definitions in the
  [recreation guide](https://app.notion.com/p/411fe8ecae8f8176b853d31f3ab380d6), sections 3–4).

## 4. Architecture

```
DDB export ──▶ importer ──▶ NOTION ──▶ compiler ──▶ Sheet Data page (sheet-data/1) ──▶ live sheet
 (file)       (repo script)  game data                (one JSON page per character)  │   reads it + Live State
                              characters                                              │
                              overrides, plays                                        └─▶ standalone build
                                                                                          (Sheet Data baked in,
                                                                                           state on the device)
```

Four layers, each with one job:

1. **Notion (source of truth).** Game-data databases and character data. Edited by Ian (usually through Clyde) and,
   indirectly, by friends' exported edits.
2. **Importer** (repo script). Reads a DDB export and upserts game-data rows and the character's build in Notion.
3. **Compiler** (repo script). Reads one character's data and every game-data row it links, applies defaults and
   overrides, and writes the result as **Sheet Data**: one page, one JSON block, schema `sheet-data/1`. This page is the
   sheet API.
4. **View** (the sheet engine plus modules). Reads only Sheet Data and state. Knows nothing about Notion databases.

### Why compile instead of assembling in the browser (Clyde's call)

A live sheet could query the game-data rows itself, but a level-15 character links 60–100 rows and each connector
call takes about a second. Compiling gives the live sheet one page to fetch (plus Live State and Saved Plays), and
makes live and standalone sheets consume the identical input. The cost: an edit to a game-data row or override shows
on a sheet only after a recompile. Recompiling is one command, and Clyde runs it after any edit he makes.

### How the scripts reach Notion (open: Ian's decision, §9)

The importer and compiler run in this repo and need Notion access. The recommended route is a Notion **internal
integration** with a token kept in a local, git-ignored `.env`, shared only with the D&D area. This is private to
Ian's machine; it does not open Notion to anyone. The alternative is Clyde doing imports by hand through the Notion
connector: no token, but slow, costly in tokens and hard to test.

## 5. Notion data model

### 5.1 Game-data databases (new)

Under a new page **D&D: Game Data**, beside D&D: Databases **(Clyde's call: keeps rules data apart from campaign
data, which Noti maintains)**:

| Database | One row per | Notable properties |
| --- | --- | --- |
| Spells | spell | Level, School, Casting time, Range, Concentration, Ritual, Classes |
| Rules Items | item definition (weapon, armor, gear, magic item) | Category, Rarity, Attunement, Weight, Damage, Properties |
| Classes | class | Hit die, Spellcasting ability |
| Subclasses | subclass | → Class |
| Features | class feature, subclass feature or species trait | Kind, → Class/Subclass/Species, Level |
| Species | species | Size, Speed |
| Feats | feat | Category (Origin, General, Fighting Style, Epic Boon), Repeatable |
| Backgrounds | background | → Origin feat |

Properties every game-data row has:

- **Name** (title).
- **DDB Key**: DDB's `definitionKey` (text). The upsert key. Unique per database.
- **Legacy** (checkbox): DDB's `isLegacy`, true for 2014 content.
- **Homebrew** (checkbox): DDB's `isHomebrew`. Homebrew from one friend's export lands in the shared databases like
  anything else, flagged. **(Clyde's call)**
- **Source** (text): book names from DDB `sources`.
- **Default Timing** (select) and **Default Intent** (multi-select): the sheet defaults (§6.1).
- **Reviewed** (checkbox): Ian has checked the defaults. Imports never touch it.
- **Imported** (date): last import that touched the DDB part.

Page body, in this order, each a single fenced JSON block under its own heading:

1. `## Sheet defaults`: planner details that every character inherits, such as
   `{"grantsAdv": true, "advNote": "...", "moveFt": 10, "once": true, "requires": "jump"}`. Hand-made. Imports never
   touch it.
2. `## DDB definition`: the raw DDB definition JSON, verbatim. Imports replace it. Keeping it raw means a later
   compiler can derive new fields without re-importing.

Rules text for the sheet comes from the DDB definition's `description` (HTML, converted to text at compile time).

**Rules Items vs Items & Artifacts:** Items & Artifacts stays the campaign/story record (holder, lore, session logs).
It gets one new optional relation, **Rules Item**, so a story item like Blackrazor can point at its rules row. **(Clyde's
call)**

### 5.2 Characters (existing database, extended)

New properties on D&D Characters: relations **Spells**, **Rules Items**, **Feats**, **Features**, **Class Rows**,
**Subclass Rows**, **Species Row**, **Background Row**, plus **Sheet Modules** (multi-select: Atlas, Tinker, Mounts,
Dragon Rider, …) and **Sheet Mode** (select: Live, Standalone). The relations are for browsing and for Noti; the
importer keeps them in sync with the build. The existing summary properties (Level, HP, AC, ability scores, Class,
Subclass, Species) are refreshed by each import.

Under each character's row, child pages, each holding exactly one fenced JSON block:

| Page | Schema | Written by | Purpose |
| --- | --- | --- | --- |
| Character Build | `character-build/1` | importer (DDB part), Ian/Clyde (custom part) | what the character has and how they use it |
| Sheet Data | `sheet-data/1` | compiler only | the compiled sheet input. Never hand-edited |
| Live State | `toki-state/1` → `sheet-state/1` | the live sheet only | HP, slots, uses, plan, coins, module state |
| Saved Plays | `toki-plays/1` → `sheet-plays/1` | the live sheet, Clyde (merging friend edits) | plays |

**Character Build** has two halves, kept apart so a re-import can't clobber hand work:

```json
{
  "schema": "character-build/1",
  "ddb": {
    "characterId": 172451468,
    "exportedAt": "2026-11-06T…",
    "identity": {}, "abilities": {}, "classes": [], "hp": {}, "speed": {}, "proficiencies": {},
    "spells":   [{"key": "<DDB Key>", "prepared": true, "alwaysPrepared": false, "source": "Artificer"}],
    "items":    [{"key": "<DDB Key>", "qty": 8, "equipped": true, "attuned": false, "customName": null}],
    "feats":    [{"key": "<DDB Key>"}],
    "features": [{"key": "<DDB Key>", "level": 3}],
    "resources": [], "currency": {}
  },
  "custom": {
    "overrides": {"spell:faerie-fire": {"intent": ["Buff", "Reveal", "Control"], "note": "…"}},
    "extraEntries": [],
    "fixes": [{"path": "hp.max", "value": 221, "why": "DDB base HP entered by hand; checked against the real sheet"}],
    "modules": {"atlas": {"max": 5, "initDice": "1d4", "tool": "Cartographer's Tools"}},
    "notes": {}
  }
}
```

- **`ddb`** is replaced on every import. It holds references (DDB Keys) and per-character facts (quantity, equipped,
  prepared), not copies of rules text.
- **`custom`** is never written by the importer. `overrides` are keyed by entry key (§6.2). `extraEntries` holds
  entries DDB doesn't have (Portal Jump, Leap, Booming Blade through a weapon, homebrew). `fixes` corrects a known-bad
  export field, with a reason, and applies on top of `ddb` at compile time. `modules` holds module config.
- After an import, the importer reports any `custom` key whose target no longer exists (a swapped-out spell) as
  **orphaned**. It keeps it and tells Ian; it never deletes it.

Rules Text and Extras pages from the prototypes are retired: rules text comes from game data, and Extras (Toki's
mounts) becomes the Mounts module's config.

## 6. The sheet data contract (`sheet-data/1`)

This is the sheet API. The view reads only this, plus state. Design rules:

- **Versioned.** `schema: "sheet-data/1"`. Adding a field is a minor change; the view ignores fields it doesn't know.
  Removing or changing the meaning of a field means `sheet-data/2`, and the engine says which major versions it reads.
- **Resolved, not raw.** Every entry arrives with its final timing, intent, planner details and rules text. The view
  does no lookups and no merging.
- **No derived numbers.** To-hit, save DCs, AC, passives and spell attack stay computed in the view from base values,
  as in the prototypes. The contract carries base values and their sources.
- **Documented in the repo** as `docs/sheet-data.md` plus a JSON Schema in `schema/sheet-data-1.json`, validated by the
  compiler before it writes and by tests.

### 6.1 Defaults and overrides

For each entry, the compiler resolves timing, intent and planner details in this order, later wins:

1. Engine fallback (attacks default to intent Damage; unknown timing becomes Other).
2. Game-data row: Default Timing, Default Intent, Sheet defaults block.
3. Character override (`custom.overrides[key]`) from Notion.
4. **On a standalone sheet only:** the friend's on-device edits (§8). Applied by the view, not the compiler.

An override can replace the intent list or add to it: `{"intent": [...]}` replaces, `{"intentAdd": [...]}` adds.
The same applies to `note` and `noteAdd`. **(Clyde's call)**

### 6.2 Shape (outline)

The field names follow the prototypes' Build Data (`toki-sheet/2`) so the engine port is small. The full schema is
written in implementation; this is the outline:

```json
{
  "schema": "sheet-data/1",
  "compiledAt": "…", "characterId": "<notion page id>", "slug": "bob",
  "identity": {}, "abilities": {}, "prof": 3, "saveProf": [], "skills": {}, "ac": {}, "initiative": [],
  "speed": {}, "hp": {}, "senses": [], "defenses": {}, "training": {}, "spellcasting": {},
  "attacksPerAction": 1, "resources": [], "effects": [], "currency": {}, "inventory": [],
  "entries": [
    {"key": "spell:faerie-fire", "kind": "spell", "name": "Faerie Fire", "timing": "Action",
     "intent": ["Buff", "Reveal"], "planner": {"grantsAdv": true, "free": "ff-free", "conc": true},
     "spell": {"lvl": 1, "range": "60 ft", "save": "DEX"}, "src": "Cartographer",
     "rules": {"meta": "1st-level evocation · Action · 60 ft · Concentration, 1 minute", "text": "…"},
     "legacy": false, "ddbKey": "…", "overridden": ["intent"]}
  ],
  "features": [], "traits": {},
  "modules": {"atlas": {"config": {}}},
  "warnings": [{"code": "orphaned-override", "key": "spell:shield", "message": "…"}]
}
```

`entries` replaces the prototypes' separate attacks/actions/spells/features lists with one list. Each entry keeps its
kind-specific block (`attack`, `spell`, `action`) for the planner and the tabs. Entry keys keep the prototype format
(`atk:`, `act:`, `spell:`, `feat:`, `item:`, `uni:`; slug of the name) so existing Saved Plays and Live State keep
working.

`warnings` carries compile-time problems (orphaned overrides, failed export checks, legacy content) for the sheet to
show.

## 7. View: core engine and modules

- **Core engine** (`src/`): layout, tabs, the everything-list with timing/intent/search/ready-now filters, the turn
  planner and warnings, saved plays, dice, rests, conditions, inventory, currency, rules text. Universal 2024 rules
  (basic actions, action economy, dice math) stay in engine code, as now.
- **Store adapter**: the engine talks to one interface: `loadSheetData()`, `loadState()`, `saveState()`,
  `loadPlays()`, `savePlays()`. **NotionStore** implements it with the `mcp` capability (live). **LocalStore**
  implements it with embedded Sheet Data and browser storage (standalone). Nothing else in the engine knows which mode
  it is in.
- **Modules** (`src/modules/<id>.js`): a module declares an id, which **slots** it fills, its state (stored under
  `state.modules[id]`) and its config (from Sheet Data `modules[id]`). Slots in phase 1: header tracker, Turn tab
  panel, entry-row decorator (for riders such as Dragon Rider), Inventory section, its own tab. The build inlines only
  the modules a character enables. Phase 1 modules, extracted from the prototypes: **Atlas** and **Tinker** (Bob),
  **Mounts** and **Dragon Rider** (Toki). Which slots exist is settled by extracting these four. If one doesn't fit, the
  slot list changes rather than the module bending.
- Character-specific behavior in the engine today ("Target is a Dragon", the Extras tab, Atlas map holders, Tinker's
  items) moves into modules. The engine keeps no character-specific code.
- **The prototypes' features carry over.** Bob v7 is the base. Toki v10's extras (Extras tab, dragon rider, crit
  ranges, steed stat blocks) come back as engine features or modules. Bob's later additions (currency editing,
  hands-count warning, Jump rounds-left) apply to both.

## 8. Delivery

`scripts/build.mjs <slug>` produces one page per character in `dist/`, using the character's **Sheet Mode**:

- **Live:** the engine plus NotionStore plus enabled modules, with the character's Notion page IDs in its config.
  Published with the `mcp` capability for Notion. Loads Sheet Data, Live State and Saved Plays (three fetches) and
  auto-saves Live State as today.
- **Standalone:** the engine plus LocalStore plus enabled modules, with Sheet Data and Saved Plays embedded. No `mcp`
  capability. State saves in browser storage, namespaced by character. Published as an artifact that Ian shares with
  the friend; republishing to the same link keeps the friend's state.

**Friend edits (standalone only).** The friend can change intent tags, timing, notes and plays. Edits are stored on
the device as an overlay (`sheet-edits/1`) and applied on top of the baked data. **Export my changes** saves a small
JSON file of just the overlay, which the friend sends to Ian. Clyde merges it into the character's `custom.overrides`
and Saved Plays in Notion, then recompiles and rebuilds. After a rebuild, overlay edits that are now part of the baked
data are dropped from the overlay. Edits that point at something no longer in the data show as orphaned and stay
until the friend removes them. Export also covers state (HP, slots, plan) so a friend can move devices.

## 9. Open decisions for Ian

1. **Notion access for the scripts:** an internal integration token in a local `.env` (recommended), or Clyde doing
   imports by hand through the connector. See §4.

Settled by Clyde during review (Ian can overrule any of these):

- **Recompiles:** Clyde recompiles after every Notion edit he makes. If Ian edits Notion by hand, the sheet shows the
  change after he asks Clyde to recompile. Sheet Data records `compiledAt`, and the live sheet shows it.
- **Weapon Mastery picks** aren't in DDB exports, so they live in `custom` (as overrides or `fixes`) and survive
  re-imports.
- **Noti:** the Characters database stays view-only for Noti's session pipeline. The new relations don't change
  anything Noti relies on.

## 10. Phase 1 plan outline (detail in the implementation plan)

1. **Notion access and schema.** Set up access (§9). Create D&D: Game Data and its eight databases; add the new
   Characters properties and the Items & Artifacts relation.
2. **Importer.** Export → game-data upserts plus Character Build `ddb` half plus Characters relations and summary
   properties. Reuse field-parsing logic from `toki_sheet/distill.py` where it holds up. Export checks compare known
   risky fields against the prototypes' hand-checked values and report differences.
3. **Import Toki and Bob.** Toki's export is attached to his Characters row (2026-11-05). Bob has no export attached;
   Ian provides a fresh one.
4. **Migrate hand work.** From the prototype Build Data pages: intents and planner details become game-data defaults
   where they are generic and character overrides where they are not; Portal Jump, Leap and other non-DDB entries go to
   `extraEntries`; known-bad fields go to `fixes`. Ian reviews the list of defaults set (Reviewed checkbox).
5. **Contract and compiler.** Write `sheet-data/1` docs and JSON Schema, then the compiler with validation.
6. **Engine refactor.** Port Bob v7 to read `sheet-data/1` through the store adapter; extract Atlas and Tinker; bring
   in Toki's features as engine features or Mounts and Dragon Rider modules.
7. **Verify against the prototypes.** For both characters: every derived number (AC, to-hit, DCs, saves, skills,
   passives, HP, slots) matches the prototype sheet or the difference is explained; every saved play loads without
   unexpected warnings; Live State from the prototypes loads without loss. Playwright tests with mocked Notion, as now.
8. **Publish.** Toki and Bob live sheets on Ian's account. One standalone build of Toki or Bob to prove the friend
   path, including Export my changes and a round trip through Clyde's merge.
9. **Retire** the prototype Build Data and Rules Text pages (move them to an archive page, not delete) once Ian has
   played a session on the new sheets.

## 11. Left to the builder

- The exact JSON Schema for `sheet-data/1`, `character-build/1`, `sheet-state/1`, `sheet-plays/1`, `sheet-edits/1`.
- Notion property types and option colors, within §5.
- Converting DDB HTML descriptions to sheet text.
- How export checks pick which fields to compare.
- Script language and structure in the repo (Node, matching the existing build and tests, unless there is a reason).
