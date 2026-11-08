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

Let `<run>` be `.superpowers/sdd/ddb-sync-runs/<today>-<slug>` (git-ignored scratch; `mkdir -p` its folder).

1. **Read and say the date.** Open the export, check `source` is `dndbeyond-character-v5`, and tell Ian the
   `exportedAt` date and the character name. If it looks stale, ask before going on.
2. **Plan.** `node scripts/sync-plan.mjs <export.json> --out <run>-plan.json`. It reads Notion and writes nothing.
   Read the identity line first:
   - matched by ID: go on;
   - similar names only: ask Ian whether it is that row; if yes, he sets its `DnD Beyond` URL (or you do, on his say),
     then re-plan;
   - no match: ask before creating a Characters row, and only create it on a yes.
3. **Set up if new.** If the plan says "none (new character)", pick a slug with Ian and run
   `node scripts/new-character.mjs <slug> <characterPageId>`. The Character Build page is made by the first apply.
4. **Narrate.** Tell Ian what changed for the character (identity, added and removed features, spells, items,
   creatures, numbers, locked features) and what will be written without asking. Include the export checks and the
   export's date.
5. **Ask.** For each near-match, changed row and conflict in the plan, one at a time with a recommendation (see
   sync-rules sections 4 to 6). Do the rules-anomaly checklist from the plan's `facts` and label your findings as
   judgment. For a link whose definition may differ, re-plan with the decisions so far
   (`node scripts/sync-plan.mjs <export.json> --decisions <run>-decisions.json --out <run>-plan.json`) and ask the
   changed-definition question with it. The hash for `acceptChanged` / `declineChanged` is the export definition's:
   ```
   node --input-type=module -e "import {readFileSync} from 'node:fs'; import {parseExport} from './src/ddb/parse-export.mjs'; import {hashOf} from './src/import/rows.mjs'; const p=parseExport(JSON.parse(readFileSync(process.argv[1],'utf8'))); for (const db in p.definitions) for (const d of p.definitions[db]) if (d.ddbKey===process.argv[2]) console.log(hashOf(d.raw))" <export.json> <ddbKey>
   ```
6. **Triage features.** For each Review candidate propose a `Sheet Support` value with a one-line reason
   (feature-review guide). Put the whole list to Ian once, and record his answers in `review`.
7. **Write the decisions file** `<run>-decisions.json` (`sync-decisions/1`, shape in sync-rules section 7). Use the Write
   tool, not a heredoc. Keep the copy of the plan beside it.
8. **Dry run.** `node scripts/sync-apply.mjs <slug> <export.json> <run>-decisions.json --dry-run`. Show Ian the report.
   A refusal ("matches nothing", "needs a link or separate decision") means fix the decisions file, not the code.
9. **Apply.** `node scripts/sync-apply.mjs <slug> <export.json> <run>-decisions.json`. It imports, records the answers
   and writes `docs/imports/<date>-<slug>.md`.
10. **Compile.** `node scripts/compile.mjs <slug>`. Report entry count and warnings.
11. **Test.** `npm run test:unit`, and `npm test` when sheet code changed.
12. **Matches DDB.** Build the comparison table (sync-rules section 8) from the compiled Sheet Data and give it to
    Ian to check against his DDB sheet. Fix each mismatch in code or data, or record it as a `ddb-mismatch` answer
    with his reason (then re-run steps 8 to 10 for the record).
13. **Report.** Summarise what was written, what Ian decided, the feature-review values, warnings, creatures and the
    existing-collisions cleanup list. Offer, but do not start, building or publishing a sheet.

## If something is off

- A script that throws before writing leaves Notion untouched; read the message and fix the input.
- Rows that say only the stored hash is old: `node scripts/rehash-rows.mjs --dry-run`, then without the flag, with Ian's OK.
- Shell escapes get mangled on this machine: write JSON and code with the Write or Edit tool.
