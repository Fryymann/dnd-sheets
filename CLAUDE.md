# dnd-sheets: working notes

- Edit the engine in `src/sheet.html`, never a file in `dist/`. Rebuild with `npm run build` and run `npm test` before publishing.
- Character-specific values belong in `characters/<slug>.json`. If the engine needs a new per-character value, add it
  to the config and read it from `CONFIG`; don't hardcode a character in the engine.
- Character data lives in Notion, not in this repo. `tests/fixtures/` is a snapshot for tests only.
- Never write a Live State page by hand: the sheet auto-saves it with `replace_content` and a hand edit races with that.
- Entry keys (`atk:`, `act:`, `spell:`, `feat:`, `item:`, `uni:`) are slugs of names. Renaming an entry breaks any
  saved play that uses it, so update Saved Plays in the same change.
- Rules Text entries point at `texts` by index: append only, never insert in the middle.
- Rules are D&D 2024 throughout (Magic action, weapon mastery, one slot spell per turn).
- Intent tags are judgment calls that Ian reviews. Use the existing vocabulary (Damage, Control, Buff, Debuff, Protect,
  Heal, Move, Reveal, Utility); a new tag needs his OK.
- Don't build the Game Data databases (items, races, classes and so on) until Ian approves a schema.
