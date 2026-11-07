# dnd-sheets

D&D 5e (2024) character sheets that read and write their data in Notion and are published as Claude artifacts.

Each sheet puts everything a character can do in one list, filtered by **timing** (what it costs in a turn) and
**intent** (why you'd do it), with a turn planner that warns about action-economy and resource problems and saved
**plays**. The full design is in the Notion guide:
[Character Sheet Recreation Guide (Bob v7)](https://app.notion.com/p/411fe8ecae8f8176b853d31f3ab380d6).

## Layout

| Path | What it is |
| --- | --- |
| `src/sheet.html` | The sheet engine. One self-contained page, vanilla JS. Shared by every character. |
| `characters/<slug>.json` | Per-character config: name, title and the Notion page IDs for the character's data pages. |
| `scripts/build.mjs` | Injects a character's config into the engine and writes `dist/<slug>.html`. |
| `dist/` | Built pages, one per character. These are what gets published. |
| `tests/` | Playwright tests that load a built sheet with Notion mocked from `tests/fixtures/<slug>/`. |
| `legacy/` | The original single-file sources from the Skylinks prototype (Bob v7, Toki v10), kept for reference. |

## Use

```sh
npm install
npx playwright install chromium
npm run build          # every character, or: node scripts/build.mjs bob
npm test               # build, then run the tests
```

## Data lives in Notion

Every character has four data pages (five with Extras) under its row in the D&D Characters database. Each page holds
exactly one fenced JSON block:

- **Build Data** (`toki-sheet/2`): stats, attacks, actions, spells, features, inventory, resources, intent and timing tags. Edited by hand.
- **Live State** (`toki-state/1`): HP, slots, uses, plan, coins. Written only by the sheet. Never hand-edit it.
- **Saved Plays** (`toki-plays/1`): the sheet adds, updates and deletes plays.
- **Rules Text** (`toki-rules/1`): deduplicated rules text, looked up by array index.

The schema names still say `toki-` because the live pages use them.

## Publishing

`dist/<slug>.html` is published as a Claude artifact with the `mcp` capability for the Notion connector
(tools `notion-fetch` and `notion-update-page`). Open it once in claude.ai, allow Notion, and check that the sync dot turns green.
