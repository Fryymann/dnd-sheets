# dnd-sheets: working notes

- Notion is the source of truth. Change rules data or a character in Notion (game-data row, Character Build
  `custom`), then `node scripts/compile.mjs <slug>`. Never hand-edit a Sheet Data page; never hand-edit Live State
  (the sheet auto-saves it and a hand edit races with that).
- Imports replace only Character Build `ddb` and a row's DDB part. `custom`, a row's `## Sheet defaults` block and its
  **Reviewed** checkbox are hand work; nothing automated overwrites them.
- The sheet reads `sheet-data/1` only (`docs/sheet-data.md`). Adding a field is fine; changing what one means needs
  `sheet-data/2`.
- Character-specific behavior goes in a module (`docs/modules.md`), not in the engine.
- Entry keys (`atk:`, `act:`, `spell:`, `feat:`, `item:`, `uni:`) are slugs of names. Saved Plays and Live State use
  them. To keep a key when a name changes, set `key` on the override.
- Intent vocabulary: Damage, Control, Buff, Debuff, Protect, Heal, Move, Reveal, Utility. A new tag needs Ian's OK.
- Rules are D&D 2024. DDB `isLegacy` content shows a "2014" chip.
- DDB exports lie in four places (see dnd-core `src/checks.mjs`, package `dnd-core`): chosen ASIs/proficiencies have `isGranted:false`,
  `spellSlots[].available` is 0, `prepared` is always false, and magic weapon bonuses hide in `grantedModifiers`.
- Run `npm run test:unit` and `npm test` before publishing. The Notion token is in `.env`; never print or commit it.
- Write shell-free: this machine's tool layer mangles `backslash-u escapes (U+2028)` and doubled backslashes in heredocs; prefer the
  Edit tool or a script file for code with escapes.
- To sync a D&D Beyond export (import, level up, new character) use the `ddb-sync` skill (`.claude/skills/ddb-sync/`); the rules are in `docs/guides/`.
