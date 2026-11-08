# SDD ledger — plan: docs/superpowers/plans/2026-11-07-notion-sheet-data.md
Spec: docs/superpowers/specs/2026-11-07-notion-sheet-data-design.md
Branch: phase1-notion-data (from main 0ef06de)

## Pre-flight
- T1→T2,T3,T6,T8: NotionLike from makeClient. Consistent.
- T2→T6,T8: readJson/writeJson/MAX_JSON_CHARS/PageTooLargeError. Consistent.
- T3→T6: notion-ids.json DB ids. Consistent.
- T4→T6,T7,T8: parseExport Definition {ddbKey,...}, htmlToText. Consistent.
- T5→T6,T8,T11,T12: validate(schemaId,value). Consistent.
- T8→T9: sheet-data/1 + rulesPage. T9 NotionStore config includes rulesPage. Consistent.
- T9→T10,T11: SheetStore interface; state.modules. Consistent.
- T11→T12: sheet-edits/1 shape matches T5 example. Consistent.
Task 1: complete (commits 5facec4..509257b, tests: npm run test:unit → ℹ duration_ms 113.2653)
Task 2: complete (commits 509257b..818e9b5, tests: npm run test:unit → ℹ duration_ms 114.4306)
Task 3: complete (commits 818e9b5..c98d075, tests: npm run test:unit → ℹ duration_ms 120.0814)
Task 4: Ruling: Toki's attached export is dated 2026-08-13 (level 14), not 11-05 — fixture named toki-2026-08-13.json; tests assert devlog-confirmed level-14 values — cost if wrong: none for parser tests; live import must use a fresh export (asked Ian).
Task 4: Ruling: Bob fixture deferred until Ian supplies an export; parser verified on Toki + Tythus (2 of 3 fixtures) — cost if wrong: Bob-specific shapes (multiclass, artificer) untested until then; add a Bob test when the file arrives.
Task 4: Ruling: subclass features come from classes[].classFeatures where definition.classId == subclassDefinition.id (subclassDefinition.classFeatures are keyless summaries) — verified on both fixtures.
Task 4: Ruling: Source is "DDB source <id> p.<n>" (exports carry no book names) — cost if wrong: cosmetic; a source-name lookup can be added later.
Task 4: Ruling: raw class/subclass/species definitions stored without nested classFeatures/racialTraits (they get their own Feature rows) — keeps rows under the page cap.
Task 4: complete (commits c98d075..c9195af, tests: npm run test:unit → ℹ duration_ms 140.5414)
Task 5: complete (commits c9195af..092891b, tests: npm run test:unit → ℹ duration_ms 260.9482)
Task 6: Ruling: added a "DDB Hash" rich_text property to every game-data DB (sha1 of the raw definition) so re-imports detect change from the query results alone, with no per-row page reads — cost if wrong: one extra column; remove from COMMON_PROPS if unwanted.
Task 6: Ruling: "Imported" date is set only when a row is created or its DDB part changes (spec: "last import that touched the DDB part"); a no-change re-import writes nothing — cost if wrong: Imported reads as "last changed" rather than "last seen".
Task 6: Ruling: entry-key helpers (src/compile/keys.mjs) created here because orphan detection needs them; Task 8 extends and tests them further.
Task 6: Ruling: spell "Classes" multi-select is a union across imports (several characters' classes), not replaced.
Task 6: Ruling: live import used Toki's 2026-08-13 export (the only one attached); re-import with a fresh export when Ian provides it. Bob not imported yet (no export).
Task 6: Fix found in live dry-run: armor "+N" (armor-class bonus) was flagged as suspect — test added RED→GREEN.
Task 6: complete (commits 092891b..9c2ab9c, tests: npm run test:unit → ℹ duration_ms 369.2274)
Task 7: Ruling: live migration deferred until fresh DDB exports for Toki (level 15) and Bob are imported — the Aug export is level 14, so migrating now would record the level gap as permanent fixes (dry run confirmed: 9 level-15 spells "unmatched", slots 4/3/3/2 vs 4/3/3/1) — cost if wrong: none; code + dry run are done.
Task 7: Ruling: all prototype attacks carried as custom.extraEntries (hand-tuned to-hit/damage pieces); DDB-derived attacks are not built in phase 1 — cost if wrong: new characters (Taz) need attacks derived from DDB weapons before they get a sheet; that is a phase-2 compiler feature.
Task 7: Ruling: prototype blocks the compiler can't derive yet (resources, effects, ac, initiative, saveBonuses, training, senses, defenses, …) carried as fixes; fix paths address compiled sheet-data (applied after compile), not the ddb half — keeps Live State resource ids stable — cost if wrong: these blocks don't update from DDB until derived in a later phase.
Task 7: Ruling: an override may carry `key` to keep the prototype entry key when DDB's name gives a different slug (e.g. act:paladin-s-smite-divine-smite) — keeps Saved Plays and Live State working; the compiler must honor override.key.
Task 7: Ruling: mergeDefaults is the multi-character step (plan named only planMigration) — intent intersection on the row, replacing override per character.
Task 7: Fix from dry run: key-order differences were reported as fixes — test RED→GREEN (canonical JSON compare).
Task 7: complete (commits 9c2ab9c..15bb321, tests: npm run test:unit → ℹ duration_ms 337.2773)
Task 8: Ruling: compiler tests use Toki (Aug export + prototype migration), not Bob — Bob has no DDB export yet — cost if wrong: Bob-specific compile paths (multiclass, extra entries without DDB match) covered only once his export arrives.
Task 8: Ruling: resources[].reset is any string (SR/LR reset on rests; "Consumable", "7 days" shown as text) — Toki's Horn of Valhalla resets every 7 days; the engine already treats unknown values as text. Schema + doc updated.
Task 8: Ruling: play-key test asserts compile breaks nothing that resolved on the prototype; act:inspired-strike and act:war-caster-opportunity-spell were already missing on the prototype (Toki handoff) and stay missing.
Task 8: Ruling: rows carry the raw DDB definition; the compiler derives spell level/range/casting time from it (same helpers as the parser) rather than from Notion properties.
Task 8: Live: `node scripts/compile.mjs toki --out` read path verified against Notion (43.6 KB, 26 entries); writing the Sheet Data page waits for the migration (Task 7 ruling).
Task 8: complete (commits 15bb321..cdf9a7e, tests: npm run test:unit → ℹ duration_ms 345.9511)
Task 9: Ruling: the engine keeps its internal model; a toEngine(sheetData) adapter rebuilds attacks/actions/spells/features from entries, and rules text comes from entries[].rules — smallest port; engine internals change in Task 10 only where modules need it — cost if wrong: adapter must grow with the contract.
Task 9: Ruling: Bob's sheet-data fixture is synthesized from his prototype (scripts/make-fixtures.mjs) because he has no DDB export; Toki's uses the real export+migration+compile path — cost if wrong: Bob's engine tests don't exercise DDB-derived entries until his export is imported (regenerate then).
Task 9: Ruling: Toki plays with steps already missing on the prototype (inspired-strike, war-caster) are allowed those two "isn't in the build" warnings only.
Task 9: Ruling: build.mjs exports buildPage(); live builds without notion.sheetData still build (warning) and the sheet says "no Sheet Data page yet" at runtime.
Task 9: Note: tool layer turned "backslash-u escapes (U+2028)" text into the real character in written files; scriptJson now builds escapes from char codes (verified </script> round-trips).
Task 9: complete (commits cdf9a7e..5603e2b, tests: npx playwright test →   22 passed (14.6s))
Task 10: Ruling: slots grew beyond the plan's list to fit the four modules without bending them: sideBox, inventorySection, planButtons, playChip, tab/renderTab, plus hooks initiative, attack (the plan's entryDecorator), restNote, onRest, onAction/onInput/onChange — documented in docs/modules.md.
Task 10: Ruling: "Target is a Dragon" keeps plan.vsDragon and play.vsDragon as data fields (existing Saved Plays carry them); the module owns the toggle, chip and attack decorator — cost if wrong: a field name in core state that only one module uses.
Task 10: Ruling: Toki's Extras tab is now labelled "Mounts" (plan wording); old tab choice in browser storage falls back to Turn.
Task 10: complete (commits 5603e2b..81518ba, tests: npx playwright test →   27 passed (15.4s))
Task 11: Ruling: friend edits (intent/timing/note) are edited inline under an opened entry in the Turn list; Export/Import buttons sit in the header status bar; a note override shows as the entry's note/description.
Task 11: Ruling: added scripts/build-standalone.mjs (reads Sheet Data + Saved Plays from Notion, embeds them) — the plan's build.mjs `--mode standalone` would have needed Notion access inside the build; a separate script keeps build.mjs offline. Not run live yet (no compiled Sheet Data page).
Task 11: Ruling: a declined download shows "Export cancelled"; an unavailable downloads capability shows the JSON in a copy box.
Task 11: complete (commits 81518ba..45ea09e, tests: npx playwright test →   34 passed (15.7s))
Task 12: Ruling: planMerge takes the compiled sheet's entry keys as an argument (CLI reads them from the Sheet Data page) rather than recomputing keys from rows — it checks against exactly what the friend's sheet showed, renamed keys included; an edit to a renamed entry merges into the override that carries that key.
Task 12: complete (commits 45ea09e..52e17a4, tests: npm run test:unit → ℹ duration_ms 354.6481)
Task 13: Ruling: parity renders both sides with the new engine (new pipeline vs sheet-data built straight from the prototype Build Data) instead of loading the old v7/v10 pages — same DOM, so differences can only come from data; engine behavior is covered by the play tests — cost if wrong: an engine regression vs v10 that no play exercises would not show here.
Task 13: Fix found by parity: migration dropped Toki's climb speed (compared speed.walk only) — test RED→GREEN; now compares the whole speed block.
Task 13: Ruling: parity allow-list removes the token "Stowed" in attacks (DDB equipped state differs from the prototype's untracked inventory), numbers still compared.
Task 13: Ruling: Steps 4 (publish) and 6 (retire prototype pages) not done — they need Ian's fresh DDB exports for Toki and Bob, then import → migrate → compile live. Bob's existing artifact left on the v7 build so it keeps working. Also not done: live parity re-run on fresh data.
Task 13: complete (commits 52e17a4..0267f26, tests: npm test →   36 passed (15.9s))

## Final review (fresh reviewer, opus): With fixes. 0 Critical, 4 Important, 11 Minor.
Final: re-graded Minor 1 (duplicate entry keys dropped silently) to Important — loses a spell/feature with no word (review focus 3).
Final: re-graded Minor 2 (timing edits on attacks have no effect) to Important — a friend's edit silently lost (spec anti-goal).
Final: fixed retries on writes (I1) — "a 5xx on a write is not retried…" + "429 and 529 are retried for writes too" RED→GREEN; SDK retries off (retry:false); suite 97/97.
Final: fixed orphan report key mismatch (I2) — "orphan check uses the compiled keys…" RED→GREEN; compileEntries() is now the single source of entry keys (importer uses it; buildEntryKeys removed); suite 98/98.
Final: fixed friend play merge (I3) — per-play decisions against build-time hashes (added/changed/deleted/unchanged/conflict keeps both), play steps not on the sheet listed; 7 unit tests + "the export records each built-in play's hash…" RED→GREEN; suite 105 unit / 37 browser.
Final: fixed frozen fixes (I4) — fixes record ddbWas; compile emits stale-fix when DDB changes; 2 tests RED→GREEN; suite 107/107.
Final: fixed duplicate keys (re-graded M1) — duplicate-key warning; test RED→GREEN; suite 108/108.
Final: fixed attack timing edits (re-graded M2) — "a timing edit on an attack takes effect" RED→GREEN; suite 108 unit / 38 browser.
Final: Ruling: reviewer Minor 9 (.env.example missing) is wrong — the file is tracked (git ls-files) and .gitignore excludes only `.env`.
Final: minor (deferred): importBackup validates only schema/slug — a malformed backup file can break a friend's sheet until storage is cleared; validate overrides' shape and esc(st.id).
Final: minor (deferred): mounts module inserts numeric stat-block fields without esc/Number coercion (data is Ian's own Notion config).
Final: minor (deferred): merge-edits CLI: childPage doesn't paginate; no script writes notion.sheetData/characterBuild ids back into characters/*.json; skipped edits are console-only.
Final: minor (deferred): network errors (no status) aren't retried; a re-run recovers.
Final: minor (deferred): compile CLI lists each row page twice (two readJson calls per row).
Final: minor (deferred): htmlToText throws on an out-of-range numeric entity, aborting compile.
Final: minor (deferred): standalone page carries Notion page ids in SHEET_CONFIG (not credentials; could be nulled).
Final: minor (deferred): v7 Bob artifact and a new Bob sheet must not share Live State (module state moves under S.modules); cut over at once.
