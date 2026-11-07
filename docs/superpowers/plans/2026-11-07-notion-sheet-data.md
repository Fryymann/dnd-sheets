# Notion Sheet Data (Phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move Toki and Bob onto shared Notion game-data databases, a compiled `sheet-data/1` contract, and one core sheet engine with modules, deliverable as live (Notion) or standalone (baked-in) pages.

**Architecture:** Node scripts in this repo talk to Notion through the official client with an internal integration token: an importer turns DDB exports into game-data rows and a Character Build page, and a compiler resolves a character into one Sheet Data page. The sheet engine (`src/sheet.html`, ported from Bob v7) reads only Sheet Data and state through a store adapter (NotionStore via the artifact `mcp` capability, or LocalStore with embedded data), and character-specific features are modules inlined at build time.

**Tech Stack:** Node 24 (ESM, `node:test` for unit tests), `@notionhq/client@5.28.0`, `ajv@8.20.0` (JSON Schema), Playwright 1.56.1 against installed Chrome (`channel: "chrome"`), vanilla JS sheet.

**Spec:** `docs/superpowers/specs/2026-11-07-notion-sheet-data-design.md`

## Global Constraints

- D&D 2024 rules throughout; carry DDB `isLegacy` through to a **Legacy** flag and show it on the sheet.
- Nothing outside Ian's account reads Notion. Friends' (standalone) pages make no Notion calls and declare no `mcp` capability.
- Notion token lives only in `.env` (git-ignored) as `NOTION_TOKEN`. Never log it, never write it into `dist/`.
- Every data page holds exactly one fenced ```json block (game-data rows: one block under each of two headings, §5.1).
- Intent vocabulary: Damage, Control, Buff, Debuff, Protect, Heal, Move, Reveal, Utility. Timing: Attack, Action, Bonus Action, Reaction, Rider, Movement, Free, Passive, Other.
- Entry keys keep the prototype format: prefix (`atk:`, `act:`, `spell:`, `feat:`, `item:`, `uni:`) + slug (lowercase, non-alphanumerics → `-`, trimmed).
- The importer never writes `custom` in Character Build, the **Reviewed** checkbox, or a row's `## Sheet defaults` block.
- Nothing is deleted from Notion by scripts. Retiring prototype pages = moving them under an archive page.
- Schemas: `sheet-data/1`, `character-build/1`, `sheet-state/1` (reads `toki-state/1`), `sheet-plays/1` (reads `toki-plays/1`), `sheet-edits/1`.
- Prototype IDs: Bob — character `411fe8ecae8f8129b870e69b9ae5962e`, Build `411fe8ecae8f8105a7e2d7d0b8628d95`, State `411fe8ecae8f81d9bc82f52d489db246`, Plays `411fe8ecae8f8103857bf11506d2f453`, Rules `411fe8ecae8f811c9584d5ecca382d78`. Toki — character `18bfe8ecae8f80b0a027f3d1e05bd66f`, Build `40ffe8ecae8f813dbadec3db96411077`, State `40ffe8ecae8f81288619c14cd149450a`, Plays `410fe8ecae8f811da498c0856f63a73f`, Rules `410fe8ecae8f81ec8933e7c8e6257beb`, Extras `410fe8ecae8f8167af38c3c61ba9031b`. Characters data source `2e4fe8ec-ae8f-805f-b4f6-000b1148ad99`; Items & Artifacts data source `224c3b30-1f8a-4274-838e-d6830af836e6`; D&D parent page `e169cacb8abe470b88906f1325cd63bb`.

## Review Focus

1. **Big pages.** Toki's Sheet Data with rules text can pass 150 KB. Notion caps a rich-text item at 2,000 characters and a block's rich_text array at 100 items, and the sheet reads pages through `notion-fetch`, which may truncate. Expect: writer chunks, refuses loudly past the cap, and the compiler splits rules text into a second page if one page won't round-trip. (Task 2, Task 8)
2. **Re-import after a change on DDB** (spell swapped, item sold). Expect: the old override/play stays, is reported as orphaned, nothing is deleted. (Task 6)
3. **Same name, two definitions** (2014 and 2024 Faerie Fire, or a homebrew copy). Expect: two rows with different DDB Keys, Legacy/Homebrew flagged, the character links the one it actually has. (Task 4, Task 6)
4. **Notion rate limits and transient failures** (429, 5xx) mid-import. Expect: throttle to ≤3 requests/s, retry with backoff, and an import that can be re-run safely (idempotent upserts). (Task 2, Task 6)
5. **Friend edits file for things that changed** (renamed entry, deleted play, edits file from an older build). Expect: merge keeps what still applies, lists the rest, never drops silently. (Task 12)

---

## File Structure

```
.env                         NOTION_TOKEN (git-ignored)
src/notion/client.mjs        token load, throttled client, retries
src/notion/pages.mjs         fenced-JSON read/write on pages, chunking
src/notion/schema.mjs        database/property definitions (data, not calls)
scripts/notion-check.mjs     verifies access to the D&D area
scripts/setup-notion.mjs     creates Game Data DBs and new properties (idempotent)
src/ddb/parse-export.mjs     DDB export → definitions + build.ddb
src/ddb/checks.mjs           risky-field checks
src/ddb/html-text.mjs        DDB description HTML → sheet text
src/import/import.mjs        upserts, Character Build, relations, orphans
scripts/import.mjs           CLI: node scripts/import.mjs <slug> <export.json>
schema/*.json                JSON Schemas for the five schemas
docs/sheet-data.md           the contract, human-readable
src/compile/compile.mjs      pure: (build, rows) → sheet-data/1
src/compile/keys.mjs         entry key + slug
scripts/compile.mjs          CLI: node scripts/compile.mjs <slug>
scripts/migrate-prototype.mjs  one-off: prototype Build Data → defaults/overrides/extraEntries/fixes
src/sheet.html               engine (reads sheet-data/1 via store adapter)
src/stores/notion-store.js   NotionStore
src/stores/local-store.js    LocalStore + edits overlay
src/modules/{atlas,tinker,mounts,dragon-rider}.js
scripts/build.mjs            engine + store + modules → dist/<slug>.html
scripts/merge-edits.mjs      sheet-edits/1 file → Notion overrides + plays
characters/<slug>.json       slug, name, mode, modules, Notion page IDs
test/unit/*.test.mjs         node:test unit tests
tests/*.spec.js              Playwright
```

---

### Task 1: Notion access and client

Ian does steps 1–2; the rest is code.

**Files:**
- Create: `src/notion/client.mjs`, `scripts/notion-check.mjs`, `.env.example`
- Modify: `.gitignore` (add `.env`), `package.json` (deps, `"test:unit": "node --test test/unit"`)
- Test: `test/unit/client.test.mjs`

**Interfaces:**
- Produces: `loadToken(env = process.env): string` (throws `Error("NOTION_TOKEN is not set. Copy .env.example to .env.")`); `makeClient({token, fetchImpl?}): NotionLike` where `NotionLike` exposes the `@notionhq/client` methods used later (`pages.*`, `blocks.*`, `databases.*`, `dataSources.*`, `search`) wrapped by `withRetry`; `withRetry(fn, {retries = 4, baseMs = 500, sleep}): Promise` retrying on status 429/500/502/503/504 honoring `retry-after`; a token-bucket throttle at 3 requests/s shared by the client.

- [ ] **Step 1 (Ian):** At notion.so/profile/integrations create an internal integration "dnd-sheets" with read content, update content and insert content. Copy the token.
- [ ] **Step 2 (Ian):** On the **D&D** page (`e169cacb8abe470b88906f1325cd63bb`) use ··· → Connections → add "dnd-sheets". Put the token in `E:\data\projects\dnd-sheets\.env` as `NOTION_TOKEN=...`.
- [ ] **Step 3: Write failing tests** — `withRetry` retries a 429 twice then returns the value (sleep stub records `[500, 1000]`, or `retry-after` seconds ×1000 when present); does not retry a 400; gives up after 4 retries rethrowing the last error; `loadToken({})` throws the exact message above; throttle: 7 calls issued at once complete no faster than 2 s with a fake clock.
- [ ] **Step 4: Run** `npm run test:unit` → FAIL (module not found).
- [ ] **Step 5: Implement** `src/notion/client.mjs`. Read `.env` with `process.loadEnvFile()` (Node 24) when present.
- [ ] **Step 6: Run** `npm run test:unit` → PASS.
- [ ] **Step 7: Implement** `scripts/notion-check.mjs`: retrieves the D&D page and the Characters data source and prints their titles; on 401/404 prints "The dnd-sheets integration can't see <name>. Add it under ··· → Connections on the D&D page." and exits 1.
- [ ] **Step 8: Run** `node scripts/notion-check.mjs` → prints "D&D" and "D&D Characters".
- [ ] **Step 9: Commit** `feat: Notion client with throttle and retries`.

### Task 2: Fenced-JSON page I/O

**Files:**
- Create: `src/notion/pages.mjs`
- Test: `test/unit/pages.test.mjs`

**Interfaces:**
- Consumes: `NotionLike` (Task 1).
- Produces: `readJson(notion, pageId, {heading?}): Promise<any>`; `writeJson(notion, pageId, value, {heading?, intro?}): Promise<void>` (replaces only the code block under `heading`, or the page's single code block, creating it if absent); `toRichTextChunks(text): RichText[]` (≤2,000 chars each); `const MAX_JSON_CHARS = 190000`. Throws `PageTooLargeError` (exported) with `.chars` when the serialized JSON exceeds `MAX_JSON_CHARS`.

- [ ] **Step 1: Write failing tests** against an in-memory fake `NotionLike` (`test/unit/fake-notion.mjs`, reused by later tasks): round-trip of a 150,000-char JSON value through `writeJson`/`readJson` is deep-equal; chunking splits at 2,000 and never inside a surrogate pair; writing under `## Sheet defaults` leaves the `## DDB definition` block untouched; a page with two code blocks and no heading → `readJson` throws `Error` naming the page; 200,000 chars → `PageTooLargeError`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** JSON is written with `JSON.stringify(value, null, 1)`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Live probe.** `node scripts/probe-size.mjs` (create it): writes a 150 KB JSON block to a scratch page under the D&D page, reads it back through the API, prints `api-roundtrip: ok`. Then fetch the same page with the Notion connector's `notion-fetch` (by hand, in the session) and record whether the code block arrives whole. Write the result into `docs/sheet-data.md` under "Page size budget" (create the file with just that section). Archive the scratch page.
- [ ] **Step 6: Commit** `feat: fenced-JSON page read/write with chunking`.

### Task 3: Notion schema setup

**Files:**
- Create: `src/notion/schema.mjs`, `scripts/setup-notion.mjs`
- Test: `test/unit/schema.test.mjs`

**Interfaces:**
- Consumes: `NotionLike`.
- Produces: `GAME_DATA_DBS: Array<{key, title, icon, properties}>` with keys `spells, items, classes, subclasses, features, species, feats, backgrounds` (titles: Spells, Rules Items, Classes, Subclasses, Features, Species, Feats, Backgrounds); `COMMON_PROPS` (Name title; DDB Key rich_text; Legacy, Homebrew, Reviewed checkbox; Source rich_text; Default Timing select with the 9 timing values; Default Intent multi_select with the 9 intents; Imported date); `CHARACTER_PROPS` (relations Spells, Rules Items, Feats, Features, Class Rows, Subclass Rows, Species Row, Background Row; Sheet Modules multi_select [Atlas, Tinker, Mounts, Dragon Rider]; Sheet Mode select [Live, Standalone]); `ITEMS_ARTIFACTS_PROPS` (relation Rules Item → Rules Items). `planSetup(existing): Action[]` (pure; compares what exists to what should) and `applySetup(notion, actions)`. Writes the created IDs to `notion-ids.json` (committed; no secrets).

- [ ] **Step 1: Write failing tests** for `planSetup`: nothing exists → creates the "D&D: Game Data" page under `e169cacb8abe470b88906f1325cd63bb`, 8 databases, and adds the Characters and Items & Artifacts properties; everything exists → `[]`; a database missing one property → exactly one `addProperty` action; an existing property with the same name but a different type → a `conflict` action (never a change).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** Per-database properties beyond `COMMON_PROPS` come from spec §5.1's table. Features gets relations to Classes, Subclasses, Species. Subclasses → Classes. Backgrounds → Feats ("Origin feat").
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5:** `node scripts/setup-notion.mjs --dry-run` prints the plan; Ian glances at it; then run without `--dry-run`. Run it again → "Nothing to do."
- [ ] **Step 6: Commit** `feat: create Game Data databases and character properties` (includes `notion-ids.json`).

### Task 4: Parse DDB exports

**Files:**
- Create: `src/ddb/parse-export.mjs`, `src/ddb/html-text.mjs`, `src/ddb/checks.mjs`
- Fixtures: `tests/fixtures/ddb/toki-2026-11-05.json` (download the `dnd_export` file on Toki's Characters row), `tests/fixtures/ddb/bob-<date>.json` (Ian supplies), `tests/fixtures/ddb/tythus-2026-07-25.json` (copy from the chrome_extension repo)
- Test: `test/unit/parse-export.test.mjs`, `test/unit/html-text.test.mjs`

**Interfaces:**
- Produces: `parseExport(envelope): {definitions: Record<DbKey, Definition[]>, ddb: CharacterBuildDdb, checks: Check[]}` where `Definition = {ddbKey: string, name: string, legacy: boolean, homebrew: boolean, source: string, props: object, raw: object}` and `DbKey` is one of Task 3's keys; `CharacterBuildDdb` is the `ddb` half of `character-build/1` (spec §5.2). `htmlToText(html): string`. `runChecks(ddb, raw): Check[]` with `Check = {code, field, ddbValue, note}`.

- [ ] **Step 1: Write failing tests** using Toki's export: definitions include spell "Divine Smite" with a non-empty `ddbKey`, `legacy` matching its raw `isLegacy`, and `props.level === 1`; every inventory entry yields one `items` definition and one `ddb.items[]` row with `qty`, `equipped`, `attuned`; class features appear in `features` with `props.level`; `ddb.characterId === 123798538`; definitions are deduped by `ddbKey` (the same item twice in inventory → one definition, two rows only if DDB lists two). A synthetic envelope with two "Faerie Fire" definitions (one `isLegacy: true`) → two definitions with different `ddbKey`. `htmlToText("<p>Hit <strong>1d8</strong></p><ul><li>a</li></ul>")` → `"Hit 1d8\n• a"`. An envelope whose `source` isn't `dndbeyond-character-v5` → throws naming the source.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** Port field logic from `toki_sheet/distill.py` (`\\wsl.localhost\Ubuntu\home\ideans\data\projects\dnd\projects\toki_sheet\distill.py`) where it applies: ability scores (base + bonus + override), HP, proficiencies, `characterValues` names/notes. Read that file's DEVLOG entry for the four untrustworthy fields and make each a `runChecks` rule (`code: "suspect-<field>"`).
- [ ] **Step 4: Run** → PASS on all three fixtures.
- [ ] **Step 5: Commit** `feat: parse DDB exports into definitions and build data`.

### Task 5: Contract and schemas

**Files:**
- Create: `schema/sheet-data-1.json`, `schema/character-build-1.json`, `schema/sheet-state-1.json`, `schema/sheet-plays-1.json`, `schema/sheet-edits-1.json`, `src/schema/validate.mjs`
- Modify: `docs/sheet-data.md` (full contract doc: versioning rule, every field, the resolution order from spec §6.1, page size budget from Task 2)
- Test: `test/unit/schemas.test.mjs`

**Interfaces:**
- Produces: `validate(schemaId, value): {ok: true} | {ok: false, errors: string[]}` for the five ids above. `sheet-data/1` follows spec §6.2: `entries[]` each with `key, kind ("attack"|"action"|"spell"|"feature"|"item"), name, timing, intent[], planner{}, src, rules{meta,text}, legacy, ddbKey|null, overridden[]` plus the kind block (`attack`, `spell`, `action`) carrying the prototype `toki-sheet/2` fields (recreation guide §7). Unknown top-level fields are allowed (minor-version rule).

- [ ] **Step 1: Write failing tests:** a hand-written minimal valid Sheet Data passes; missing `schema` fails; an intent outside the vocabulary fails; a timing outside the 9 values fails; an extra unknown top-level field passes; `sheet-edits/1` example `{schema, slug, builtAt, overrides:{key:{intent:[…]}}, plays:[…], state:{…}}` passes.
- [ ] **Step 2: Run** → FAIL. **Step 3: Write schemas and `validate`** (ajv, draft 2020-12, `allErrors`). **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: sheet data contract and JSON Schemas`.

### Task 6: Importer

**Files:**
- Create: `src/import/import.mjs`, `scripts/import.mjs`
- Modify: `characters/bob.json`, create `characters/toki.json` (add `mode`, `modules`, `notion.characterBuild`, `notion.sheetData`, `notion.state`, `notion.plays`)
- Test: `test/unit/import.test.mjs`

**Interfaces:**
- Consumes: `parseExport`, `readJson`/`writeJson`, `NotionLike`, `notion-ids.json`, `validate`.
- Produces: `importCharacter(notion, {slug, envelope, now}): Promise<ImportReport>` with `ImportReport = {created: {[db]: n}, updated: {[db]: n}, unchanged: {[db]: n}, orphans: string[], checks: Check[], buildPageId}`. CLI `node scripts/import.mjs <slug> <export.json> [--dry-run]` prints the report.

Behavior: upsert each definition by DDB Key (query, then create or update Name/Legacy/Homebrew/Source/Imported/db-specific properties and replace the `## DDB definition` block; create a new row with an empty `## Sheet defaults` block `{}`); create Character Build under the character's row if absent; replace `ddb`, keep `custom` byte-identical; set the Characters relations and summary properties (Level, HP max, AC from DDB, ability scores, Class, Subclass, Species); compute orphans = `custom.overrides` keys and Saved Plays step keys that no longer resolve to a `ddb` entry or `custom.extraEntries`.

- [ ] **Step 1: Write failing tests** with the fake Notion and Toki's fixture: first run creates rows and reports counts; second run with the same export → all `unchanged`, zero writes to existing rows except `Imported`; `custom` round-trips untouched when `ddb` changes; a row's `Reviewed: true` and `## Sheet defaults` content survive an update; removing "Divine Smite" from the export while `custom.overrides["spell:divine-smite"]` exists → `orphans` contains it and the override is still in the page; `--dry-run` makes zero write calls; a 429 on the 3rd call still completes (retry).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Live import.** `node scripts/import.mjs toki tests/fixtures/ddb/toki-2026-11-05.json --dry-run`, review, then for real. Same for Bob once Ian supplies his export. Save both reports in `docs/imports/2026-11-<dd>-<slug>.md` and show Ian the `checks` and any `orphans`.
- [ ] **Step 6: Commit** `feat: import DDB exports into Notion`.

### Task 7: Migrate the prototypes' hand work

**Files:**
- Create: `scripts/migrate-prototype.mjs`, `docs/imports/migration-review.md` (generated)
- Fixtures: `tests/fixtures/bob/build.json` (exists), `tests/fixtures/toki/build.json` (fetch Toki's prototype Build Data once, save it)
- Test: `test/unit/migrate.test.mjs`

**Interfaces:**
- Consumes: Toki's and Bob's prototype Build Data (`toki-sheet/2`), the imported rows (by name + kind → DDB Key), `readJson`/`writeJson`.
- Produces: `planMigration(prototypeBuild, ddbIndex): {defaults: {[ddbKey]: {timing?, intent?, planner?}}, overrides: {[entryKey]: object}, extraEntries: object[], fixes: object[], modules: object, unmatched: string[]}` (pure). The CLI writes defaults to game-data rows (only where the row's `Reviewed` is false and the `## Sheet defaults` block is `{}`), and overrides/extraEntries/fixes/modules into `custom`, then writes `migration-review.md` listing every default set, every override and every unmatched entry.

Rule for default vs override: when both characters have the same entry with the same intent/timing, or only one has it and the tag is generic per the recreation guide's examples, it becomes the row default; when they differ, the row default is the intersection and each character gets an override with the rest. Entries with no DDB match (Portal Jump, Leap, Booming Blade-through-weapon attack, Precise Strike-style riders) go to `extraEntries` keeping their prototype fields. Bob's `atlas`/`tinker` and Toki's Extras/`vsDragon` riders go to `modules`. Known fixes: Toki `hp.max` 221 when DDB differs, STR, Dragonlance +2 (prototype "Open questions" list) → `fixes` with `why`.

- [ ] **Step 1: Write failing tests:** Faerie Fire in Bob's build → default `{timing: "Action", intent: ["Buff","Reveal"], planner: {grantsAdv: true, ...}}`; Portal Jump → `extraEntries`; Bob's `atlas` block → `modules.atlas.config`; an intent present on only one character for a shared entry → override on that character; an entry name with no DDB match and no prototype extra marker → listed in `unmatched`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5:** Run the migration `--dry-run`, then for real. Ask Ian to read `migration-review.md` and tick **Reviewed** on the rows he agrees with (or tell Clyde what to change).
- [ ] **Step 6: Commit** `feat: migrate prototype tags, extras and fixes`.

### Task 8: Compiler

**Files:**
- Create: `src/compile/compile.mjs`, `src/compile/keys.mjs`, `scripts/compile.mjs`
- Test: `test/unit/compile.test.mjs`, `test/unit/keys.test.mjs`

**Interfaces:**
- Consumes: Character Build, game-data rows (props + Sheet defaults + DDB definition), `htmlToText`, `validate`, `writeJson`.
- Produces: `slug(s): string`, `entryKey(kind, name): string`; `compile({build, rows, character, now}): SheetData` (pure; returns a valid `sheet-data/1` or throws with the validation errors); CLI `node scripts/compile.mjs <slug> [--out file]` reads Notion, compiles, validates, writes the Sheet Data page (create under the character's row if absent), prints size in KB. If the JSON exceeds `MAX_JSON_CHARS` or the Task 2 probe found `notion-fetch` truncates at that size, it writes `rules` to a second page "Sheet Rules" (`{schema: "sheet-rules/1", entries: {key: {meta, text}}}`) and sets `sheetData.rulesPage` to its ID.

Resolution order exactly as spec §6.1 (engine fallback → row defaults → `custom.overrides`; `intent` replaces, `intentAdd` appends; `note`/`noteAdd` likewise); `overridden` lists the fields an override changed. `fixes` apply to the `ddb` half by `path` before anything else. Weapon attacks get `kind: "attack"` with timing Attack unless `castAction`. Orphaned overrides become `warnings` with code `orphaned-override`. Legacy entries get `legacy: true`.

- [ ] **Step 1: Write failing tests** from fixtures (fake rows built from Task 4 parsed definitions + Task 7 defaults): Bob compiles and validates; `spell:faerie-fire` intent is `["Buff","Reveal"]`; with override `{intentAdd: ["Control"]}` → `["Buff","Reveal","Control"]` and `overridden: ["intent"]`; with override `{intent: ["Utility"]}` → `["Utility"]`; `fixes` `{path:"hp.max", value:221}` sets `hp.max` 221; an override for a missing key → one `warnings[]` entry with code `orphaned-override`; every prototype play step key for Bob and Toki resolves to an entry or `uni:`/`sep:` key; `keys.test`: `entryKey("act","Paladin's Smite (Divine Smite)") === "act:paladin-s-smite-divine-smite"`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5:** `node scripts/compile.mjs bob` and `toki` against Notion. Record sizes.
- [ ] **Step 6: Commit** `feat: compile characters into sheet-data/1`.

### Task 9: Engine reads sheet-data/1 through a store adapter

**Files:**
- Create: `src/stores/notion-store.js`, `src/stores/local-store.js`
- Modify: `src/sheet.html` (replace direct Notion I/O and `B.attacks/actions/spells/features` reads with `SD.entries`; replace `RT` lookups with `entry.rules`), `scripts/build.mjs` (inline store + config; `mode` from `characters/<slug>.json`), `characters/*.json`
- Test: `tests/sheet.spec.js` (adapt), `tests/fixtures/<slug>/sheet-data.json` (from `scripts/compile.mjs --out`)

**Interfaces:**
- Store interface (both stores, attached as `window.SheetStore` before the engine script): `loadSheetData(): Promise<SheetData>`, `loadState(): Promise<object|null>`, `saveState(state): Promise<void>`, `loadPlays(): Promise<object>`, `savePlays(plays): Promise<void>`, `mode: "live"|"standalone"`, `onStatus(fn)` reporting `{s: "saving"|"saved"|"dirty"|"error", text, act?, label?}` with the prototype's `errCopy` wording.
- NotionStore: config `{sheetData, rulesPage?, state, plays}` page IDs; three fetches in parallel (four with `rulesPage`); saves state with `replace_content` after 1.2 s debounce, as now. Reads `toki-state/1` and `toki-plays/1` and writes `sheet-state/1`/`sheet-plays/1`.
- LocalStore: Phase-1 minimum here (embedded `SHEET_DATA`, `SHEET_PLAYS`; state in `localStorage` key `sheet:<slug>:state`, wrapped in try/catch); Task 11 adds edits.

- [ ] **Step 1: Adapt the Playwright tests** to load `dist/<slug>.html` built from compiled fixtures, for both Bob and Toki (parameterize over slugs). Keep: loads with no page errors; every saved play loads with no warnings (with `assumedEffects`); auto-save writes valid `sheet-state/1` to the State page; no horizontal overflow at 390 px. Add: header shows "Compiled <date>" from `compiledAt`; a legacy entry shows a "2014" chip.
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement** the stores and the engine port.
- [ ] **Step 4: Run** `npm test` → PASS for Bob and Toki.
- [ ] **Step 5: Commit** `feat: engine reads sheet-data/1 through a store adapter`.

### Task 10: Modules

**Files:**
- Create: `src/modules/atlas.js`, `src/modules/tinker.js`, `src/modules/mounts.js`, `src/modules/dragon-rider.js`, `docs/modules.md`
- Modify: `src/sheet.html` (slot hosts; remove Atlas/Tinker/Extras/vsDragon code), `scripts/build.mjs` (inline modules listed in `characters/<slug>.json` `modules`)
- Test: `tests/modules.spec.js`

**Interfaces:**
- Module contract (document in `docs/modules.md`): `SheetModules.register({id, slots: {header?, turnPanel?, entryDecorator?, inventorySection?, tab?: {label}}, init(ctx), render(slot, ctx): string, onAction?(act, el, ctx): boolean})`. `ctx = {sd, config: sd.modules[id].config, state: state.modules[id] (created as {} ), changed(), esc, sgn, roll: {d20, damage}}`. `entryDecorator(entry, view, ctx)` may return `{chips?: string[], extraDice?: [{dice,type,label}], critMin?}` (Dragon Rider uses this for the anti-dragon rider and 18–20 crits).
- Prototype sources: Atlas and Tinker from `legacy/bob-sheet-v7.html`; Mounts (Extras tab: Alduin, Braegor stat blocks with own HP, attacks, checks) and Dragon Rider ("Target is a Dragon" toggle, `vsDragon` riders) from `legacy/toki-sheet-v10.html`.

- [ ] **Step 1: Write failing Playwright tests:** Bob's sheet shows the Atlas header tracker and map holders persist in `state.modules.atlas`; Tinker items picked in Inventory persist; Toki's sheet shows a Mounts tab with Alduin's HP editable and saved in `state.modules.mounts`; toggling "Target is a Dragon" adds the rider dice to the planner damage for a weapon with a `vsDragon` rider; Bob's built page contains no Mounts code and Toki's no Atlas code (string check on `dist/`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** modules and slot hosts; migrate existing Live State fields (`atlas`, `tinkered`, `extras`, `plan.vsDragon`) into `state.modules.*` on load. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: module slots and the Atlas, Tinker, Mounts, Dragon Rider modules`.

### Task 11: Standalone mode and Export my changes

**Files:**
- Modify: `src/stores/local-store.js`, `src/sheet.html` (edit controls for intent, timing, note on an entry; play edits already exist; "Export my changes" and "Import a backup" buttons shown only in standalone), `scripts/build.mjs` (`--mode standalone` override)
- Test: `tests/standalone.spec.js`

**Interfaces:**
- Edits overlay in `localStorage` key `sheet:<slug>:edits`, schema `sheet-edits/1`: `{schema, slug, builtAt, overrides: {[entryKey]: {intent?, timing?, note?}}, plays: Play[], state: object}`. Applied after Sheet Data on load. On load, overlay overrides equal to what Sheet Data now contains are dropped; overrides for keys not in Sheet Data stay and show as "orphaned" in a list on the Features tab.
- Export uses the `downloads` capability (`claude.use("downloads")`, `save({filename: "<slug>-changes-<yyyy-mm-dd>.json", data})`); when it resolves `null`, show the JSON in a selectable textarea with a Copy button. Declare `capabilities: {downloads: true}` when publishing standalone.

- [ ] **Step 1: Write failing tests:** a standalone build makes zero calls to `window.claude.use("mcp")`; changing Faerie Fire's intent persists across reload; the export payload validates as `sheet-edits/1` and contains that override; after rebuilding with Sheet Data that already includes the override, the overlay no longer contains it; an overlay override for `spell:removed-spell` shows in the orphaned list; with the downloads capability mocked to `null`, the textarea fallback appears.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: standalone mode with on-device edits and export`.

### Task 12: Merge friends' edits into Notion

**Files:**
- Create: `scripts/merge-edits.mjs`, `src/import/merge-edits.mjs`
- Test: `test/unit/merge-edits.test.mjs`

**Interfaces:**
- Consumes: `sheet-edits/1` file, Character Build, Saved Plays, `validate`.
- Produces: `planMerge(edits, build, plays): {overrides: object, plays: object, applied: string[], skipped: {key, reason}[]}` (pure); CLI `node scripts/merge-edits.mjs <slug> <file> [--dry-run]` writes `custom.overrides` and Saved Plays, prints applied/skipped, then runs compile for the slug.

- [ ] **Step 1: Write failing tests:** an intent override lands in `custom.overrides[key].intent`; an override for a key not in the build is skipped with reason `no-such-entry` and is listed; a play with the same `id` as an existing play replaces it, a new `id` is appended; an edits file whose `slug` differs from the argument → throws; invalid file → throws with schema errors; nothing in `ddb` changes.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: merge exported friend edits into Notion`.

### Task 13: Verify against the prototypes, publish, retire

**Files:**
- Create: `tests/parity.spec.js`, `docs/imports/parity-<slug>.md`
- Modify: `README.md`, `CLAUDE.md` (new workflow: import → migrate → compile → build → test → publish; merge-edits), `characters/*.json` (`artifact` URLs)

- [ ] **Step 1: Write the parity test:** load `legacy/<slug>` prototype (Bob v7 / Toki v10) with its prototype fixtures and the new build with compiled fixtures in two pages; read AC, initiative, speed, HP max, every save, every skill, passive Perception, spell DC, spell attack, every attack's to-hit and damage formula, slot counts and resource maxima from the DOM; assert equal, except differences listed in `tests/fixtures/<slug>/parity-allow.json` each with a reason.
- [ ] **Step 2: Run** → differences appear; for each, fix the data (Notion `fixes`/overrides, then recompile) or add it to the allow-list with a reason Ian agrees with. Write `docs/imports/parity-<slug>.md`.
- [ ] **Step 3: Run** `npm test` and `npm run test:unit` → all PASS.
- [ ] **Step 4: Publish** Bob and Toki live sheets (`capabilities: {mcp: {servers: [{server: "claude_ai_Notion", tools: ["notion-fetch","notion-update-page"]}]}}`) — Bob to his existing artifact URL. Ian opens each, allows Notion, confirms green sync. Publish one standalone build of Bob (`capabilities: {downloads: true}`), make an edit, export, run `merge-edits` with that file, recompile, rebuild, confirm the edit is baked in.
- [ ] **Step 5: Commit** `test: parity with prototypes; docs for the new workflow`.
- [ ] **Step 6: Retire (after Ian plays a session):** move prototype Build Data, Rules Text and Extras pages for both characters under a new "Prototype archive" page. Commit nothing (Notion only); note it in `docs/imports/`.
