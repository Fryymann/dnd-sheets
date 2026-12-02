# dnd-sheets

D&D 2024 character sheets backed by Notion. Rules data from D&D Beyond exports lives in shared Notion databases;
each character links to what it uses and keeps its own tags, notes and plays. A compiler turns that into one
**Sheet Data** page (`sheet-data/1`, the sheet's only input), and one sheet engine renders it, either live from
Notion (Ian) or as a self-contained page with the data built in (friends).

- Design: `docs/superpowers/specs/2026-11-07-notion-sheet-data-design.md`
- The contract between data and sheet: `docs/sheet-data.md`
- Character-specific panels: `docs/modules.md`

## Workflow

```sh
# one-time
npm install
cp .env.example .env            # put the dnd-sheets Notion integration token in it
node scripts/notion-check.mjs   # confirms the integration can see the D&D area
node scripts/setup-notion.mjs   # creates/updates the Game Data databases (safe to re-run)

# a character's data
node scripts/import.mjs <slug> <ddb-export.json>   # DDB export -> game data rows + Character Build (--dry-run first)
node scripts/compile.mjs <slug>                    # Notion -> Sheet Data page (set notion.sheetData in characters/<slug>.json)

# sheets
npm test                                    # unit + browser tests
node scripts/build.mjs <slug>               # live sheet -> dist/<slug>.html
node scripts/build-standalone.mjs <slug>    # friend's sheet -> dist/<slug>-standalone.html
node scripts/merge-edits.mjs <slug> <file>  # a friend's "Export my changes" file -> Notion, then recompile
```

Publish a live sheet as a Claude artifact with `capabilities: {mcp: {servers: [{server: "claude_ai_Notion", tools:
["notion-fetch", "notion-update-page"]}]}}`; a standalone one with `{downloads: true}`.

## Layout

| Path | What it is |
| --- | --- |
| `src/sheet.html` | The sheet engine. Reads only Sheet Data and state, through a store. |
| `src/stores/` | `notion-store.js` (live) and `local-store.js` (standalone). |
| `src/modules/` | Atlas, Tinker, Mounts, Dragon Rider. A character's config lists the ones it uses. |
| `node_modules/dnd-core` | The DDB export parser, rules and character math now come from the `dnd-core` package (github:Fryymann/dnd-core). |
| `src/import/` | Importer, prototype migration, friend-edit merge. |
| `src/compile/` | The compiler and entry keys. |
| `src/notion/` | Notion client (throttle, retries), fenced-JSON pages, database schema. |
| `schema/` | JSON Schemas for every page and file shape. |
| `characters/<slug>.json` | Name, mode (live/standalone), modules, Notion page ids. |
| `notion-ids.json` | Ids of the Game Data databases (written by setup). |
| `legacy/` | The Skylinks prototypes (Bob v7, Toki v10), for reference. |

## Notion pages per character

Under the character's row in D&D Characters: **Character Build** (`character-build/1`: `ddb` from imports, `custom`
by hand), **Sheet Data** (compiled; don't edit), **Live State** (written by the live sheet only), **Saved Plays**.
