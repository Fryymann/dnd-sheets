# Sheet modules

Character-specific panels and trackers are modules: `src/modules/<id>.js`. A character switches one on by listing
its id in `characters/<slug>.json` → `modules`, and the build inlines only those files. The engine has no
character-specific code.

| Module | For | Config (`sheetData.modules[id].config`) | State (`state.modules[id]`) |
| --- | --- | --- | --- |
| `atlas` | Cartographer's Adventurer's Atlas | `{name, max, initDice, tool, note}` | `{on, holders: [name]}` |
| `tinker` | Artificer's Tinker's Magic | `{res, tool, items: [name]}` | `{made: [name]}` |
| `mounts` | Mounts and companions with stat blocks, and riding one | `{extras: [stat block], companions, mountCost}`; a stat block may carry `ridingNotes: [text]` | `{hp: {id: number}, riding: id or null, independent, strike}` |
| `dragon-rider` | Attacks with an anti-dragon rider | `{}` (riders are on attacks: `attack.vsDragon = {dmg, type, adv}`) | none (uses `plan.vsDragon`) |

A module's plan-step keys need a prefix the importer and merge treat as always resolving: `uni:`, `sep:` and `mnt:`
are listed in `src/compile/keys.mjs`. Add the prefix there for a new module that offers steps.

**Riding (`mounts`).** One mount at a time (`state.riding`). While riding, the Speed vital and the planner use the
mount's Speed (the best of walk and fly; 0 if the mount is at 0 HP) and the banner shows its AC and HP, Mounted
Combatant's perks (when the character has `feat:mounted-combatant`) and the falling-off save. Plan steps: `mnt:mount:<id>`
and `mnt:dismount` (cost `mountCost` ft, default 5; ticking them changes `riding`, unticking undoes it) and
`mnt:dash` / `mnt:disengage` / `mnt:dodge` for a controlled mount's own action. "Mounted Strike" is a toggle on the
banner that gives planned attacks Advantage. A long rest dismounts.

**Formulas in a stat block (`mounts`).** A number (`ac`, `hp`, `pb`, an action's `hit`, a skill's `v`) can be a formula string
such as `"14 + PB + 3"` or `"150 + 10*LEVEL"`, and a text field (`senses`, `text`, `dmg`, `acNote`, `notes`...) can hold
`{formulas}` such as `"DEX save DC {8 + PB + CON}"`. Operators are `+ - * /` (division floors) and parentheses; names are `PB`
and `LEVEL` (the rider's) and `STR`..`CHA` (the block's own ability modifiers). A formula it can't read shows "Can't read" on the
card and counts as 0. Plain numbers still work, so only blocks that follow the rider need formulas.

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
  bar(ctx) {},                // a banner under the header, above the ability scores
  playChip(play, ctx) {},     // chips on a saved play's card
  tab: {label: "Mounts"}, renderTab(ctx) {},            // a tab of its own (tab id = module id)
  // hooks
  initiative(ctx) {},         // {dice, note} added to the Initiative roll, or null
  speed(ctx) {},              // {walk, fly, note} that replaces the Speed shown and planned with, or null
  steps(ctx) {},              // extra Turn plan entries ({k, name, time, intent, desc, moveFt, dash}); keys start "<prefix>:"
  plan(steps, ctx, {before}) {},  // one round's unfinished steps -> {speed, warns}: the planning Speed and warnings
  stepDone(step, entry, on, ctx) {}, // a plan step was ticked (on) or unticked; keep what you need on step.spent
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
