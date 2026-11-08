---
name: ddb-sync
description: Use when Ian hands over a D&D Beyond export or asks to sync, import, level up or add a character. Carries one export file through plan, questions, Notion writes and compile, talking Ian through each step.
---

# DDB sync

Takes one `dndbeyond-character-v5` export to a compiled Sheet Data page. Run from the repo root. The rules live in the
guides, so read them rather than guessing: [ddb-export](../../../docs/guides/ddb-export.md),
[sync-rules](../../../docs/guides/sync-rules.md), [feature-review](../../../docs/guides/feature-review.md).

## Write policy

- Clear changes are written without asking (new rows with no near-match, relation changes, the `ddb` half).
- Custom data is intentional: `custom`, `## Sheet defaults` and **Reviewed** are never overwritten.
- Conflicts need Ian's eyes; never resolve one yourself.
- Hard rules: never hand-edit Sheet Data or Live State, and never publish an artifact without Ian's explicit OK.

## Habits

- Narrate as you go, in plain language ("Reading Dyp's export from Nov 8... found the Characters row by DDB ID...").
- Identity is by DDB ID only. A name never matches a row.
- One question at a time, recommended answer first. Feature-review triage is the exception: one batch at the end.
- A link and its changed-definition question are presented together.
- Prepared spells are out of scope; do not count them as a DDB mismatch.

## Steps

Let `<run>` be `.superpowers/sdd/ddb-sync-runs/<today>-<slug>` (git-ignored scratch; run `mkdir -p .superpowers/sdd/ddb-sync-runs` first). The plan files are the record of what was asked, so keep every version: the first plan is `<run>-plan.json`, each re-plan writes the next number (`<run>-plan-2.json`, `<run>-plan-3.json`, ...), never over an earlier one.

1. **Read and say the date.** Open the export, check `source` is `dndbeyond-character-v5`, and tell Ian the
   `exportedAt` date and the character name. If it looks stale, ask before going on.
2. **Plan.** `node scripts/sync-plan.mjs <export.json> --out <run>-plan.json`. It reads Notion and writes nothing.
   Read the identity line first:
   - matched by ID: go on;
   - similar names only: ask Ian whether it is that row; if yes, he sets its `DnD Beyond` URL (or you do, on his say),
     then re-plan;
   - no match: ask before creating a Characters row. Only on Ian's yes, create a new row in the Characters database
     (data source `characters` in `notion-ids.json`) through the Notion connector, with `Name` set to the export's
     name and `DnD Beyond` set to `https://www.dndbeyond.com/characters/<characterId>`. Then run step 3 with the new
     page id and re-plan to confirm the match by ID.
3. **Set up if new.** If the plan says "none (new character)", pick a slug with Ian and run
   `node scripts/new-character.mjs <slug> <characterPageId>`. The Character Build page is made by the first apply.
4. **Narrate.** Tell Ian what changed for the character (identity, added and removed features, spells, items,
   creatures, numbers, locked features) and what will be written without asking. Include the export checks and the
   export's date.
5. **Ask.** For each near-match, changed row and conflict in the plan, one at a time with a recommendation (see
   sync-rules sections 4 to 6). Do the rules-anomaly checklist from the plan's `facts` and label your findings as
   judgment. For a link whose definition may differ, first write the decisions so far to `<run>-decisions.json` (same
   `sync-decisions/1` shape; step 7 completes and rewrites it), then re-plan
   (`node scripts/sync-plan.mjs <export.json> --decisions <run>-decisions.json --out <run>-plan-2.json`, the next
   free number) and ask the changed-definition question with it. The hash for `acceptChanged` / `declineChanged` is
   the `hash` on the plan's changed or near-match entry. A changed row marked "rules text unchanged" differs only in
   ids; say so when you recommend. An `unreadable-sync-decisions` conflict is not a question for the decisions file:
   tell Ian, fix or clear the row's `Sync Decisions` in Notion with his OK, and re-plan.
6. **Triage features.** For each Review candidate propose a `Sheet Support` value with a one-line reason
   (feature-review guide). Put the whole list to Ian once, and record his answers in `review`. If the plan says
   rows the character has are still Unreviewed, mention the count and offer to triage those too.
7. **Write the decisions file** `<run>-decisions.json` (`sync-decisions/1`, shape in sync-rules section 7). Complete and rewrite the file started in step 5. Use
   the Write tool, not a heredoc. The plan files stay beside it as the record of what was asked.
8. **Dry run.** `node scripts/sync-apply.mjs <slug> <export.json> <run>-decisions.json --dry-run`. Show Ian the report.
   A refusal about the decisions file ("...so nothing was written:", "Near-match definitions need a link or separate
   decision first:", "acceptChanged names a hash that is not this export's definition") means fix the decisions file
   (or re-plan), not the code. "Run node scripts/setup-notion.mjs first" means the Notion schema is behind: ask Ian
   before running it. A relation over 100 rows is a real limit: stop and tell Ian. In a dry run, "no row yet for"
   lists review keys whose rows the apply will create; the real apply re-reads rows before recording, so that is fine.
9. **Apply.** `node scripts/sync-apply.mjs <slug> <export.json> <run>-decisions.json`. It imports, records the answers
   and writes `docs/imports/<date>-<slug>.md` (a re-run the same day appends a "Re-run" section).
10. **Compile.** `node scripts/compile.mjs <slug>`. Report entry count and warnings. For a new character it also
    records `notion.sheetData` in `characters/<slug>.json`.
11. **Test.** `npm run test:unit`, and `npm test` when sheet code changed.
12. **Matches DDB.** Build the comparison table (sync-rules section 8) from the compiled Sheet Data and give it to
    Ian to check against his DDB sheet. Fix each mismatch in code or data, or record it as a `ddb-mismatch` answer
    with his reason (then re-run steps 8 to 10 for the record; the report gains a re-run section).
13. **Report.** Summarise what was written, what Ian decided, the feature-review values, warnings, creatures and the
    existing-collisions cleanup list. Offer, but do not start, building or publishing a sheet.

## If something is off

- A script that throws before writing leaves Notion untouched; read the message and fix the input.
- Rows that say only the stored hash is old: `node scripts/rehash-rows.mjs --dry-run`, then without the flag, with Ian's OK.
- Shell escapes get mangled on this machine: write JSON and code with the Write or Edit tool.
