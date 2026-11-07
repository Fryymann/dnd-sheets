# Sheet modules

Character-specific panels and trackers are modules: `src/modules/<id>.js`. A character switches one on by listing
its id in `characters/<slug>.json` → `modules`, and the build inlines only those files. The engine has no
character-specific code.

| Module | For | Config (`sheetData.modules[id].config`) | State (`state.modules[id]`) |
| --- | --- | --- | --- |
| `atlas` | Cartographer's Adventurer's Atlas | `{name, max, initDice, tool, note}` | `{on, holders: [name]}` |
| `tinker` | Artificer's Tinker's Magic | `{res, tool, items: [name]}` | `{made: [name]}` |
| `mounts` | Mounts and companions with stat blocks | `{extras: [stat block], companions}` | `{hp: {id: number}}` |
| `dragon-rider` | Attacks with an anti-dragon rider | `{}` (riders are on attacks: `attack.vsDragon = {dmg, type, adv}`) | none (uses `plan.vsDragon`) |

Config comes from Character Build `custom.modules` through the compiler. A module must work with an empty config
(render nothing) and with state it has never seen (its `normalize` builds it).

## Registering

```js
SheetModules.register({
  id: "atlas",
  normalize(own, legacyState, ctx) { return {...}; },   // build this module's state; migrate old top-level fields
  // slots: return HTML, or "" to show nothing
  sideBox(ctx) {},            // the saves/senses column (a tab on phones)
  inventorySection(ctx) {},   // after the Backpack in Inventory
  planButtons(ctx) {},        // the Turn plan's button row
  playChip(play, ctx) {},     // chips on a saved play's card
  tab: {label: "Mounts"}, renderTab(ctx) {},            // a tab of its own (tab id = module id)
  // hooks
  initiative(ctx) {},         // {dice, note} added to the Initiative roll, or null
  attack(weapon, ctx) {},     // planner: {extraDice: [dice], types: [type], adv: "label"} for this attack, or null
  restNote(kind, ctx) {},     // sentence added to the rest panel ("long" | "short")
  onRest(kind, ctx) {},       // update state when a rest is taken
  onAction(act, el, ctx) {},  // a click on [data-act]; return true if handled
  onInput(el, ctx) {}, onChange(el, ctx) {},   // form events; return true if handled
});
```

`ctx` gives: `B` (the engine's character model), `S` (state), `SD` (sheet data), `config`, `state` (this module's),
`changed()` (save and re-render), `persist()` (save only), `render()`, `esc`, `sgn`, `slug`, `resBy(id)`,
`rulesHTML(key)`, `rollD20(label, bonus, extra)`, `rollDamage(label, expr, crit)` and `ABIL`.

## Adding a module

1. Write `src/modules/<id>.js` with `SheetModules.register({id: "<id>", …})`.
2. Put its config in the character's Character Build `custom.modules["<id>"] = {config: {…}}`, recompile.
3. Add `"<id>"` to `modules` in `characters/<slug>.json`, rebuild.
4. Add a Playwright test in `tests/modules.spec.js`. If a module needs a slot that doesn't exist, add the slot to the
   engine (`modSlot("<name>")`) and to this page, rather than reaching into the engine from the module.
