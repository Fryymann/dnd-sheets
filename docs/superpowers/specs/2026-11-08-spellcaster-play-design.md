# Spellcaster play: design

Date: 2026-11-08. Author: Clyde, from a brainstorm with Ian. Status: draft for Ian's review.

## 1. Why

Ian wants his group to **play from these sheets and use D&D Beyond only to build** (level-ups, new spells, new
items; the DDB sync carries those over). A sheet is only good enough for that if nobody needs to open DDB at the table.

Bjorn Flabberhammer (Wizard 13, Order of Scribes, live sheet https://claude.ai/artifact/5SKf8vS1FxxEYm8FvQBfnN) is
the first character synced from DDB alone, and his sheet shows where a spellcaster falls short today:

- Spells live only on the Spells tab. The Actions tab has no Shield under Reactions and no spell attacks under
  Attacks. DDB has the same split; Ian works around it there by marking spells "show as attack". Spellcasters feel
  torn between the action list and the spellbook.
- The compiled spells carry no attack roll, save or damage dice, so the sheet shows "—" for every spell's Hit / DC.
  Toki's and Bob's spells have these only because their rows got hand-made Sheet defaults during the prototype
  migration.
- Every spell in the book is listed; nothing says which are prepared. Preparing is the most time-consuming part of
  playing a wizard: Ian starts from a loadout and adjusts it, today on scratch paper.
- Lasting effects are forgotten: Mage Armor, Manifest Mind, Jump, a Fog Cloud still on the field. The sheet tracks
  concentration, and "is on" effects exist only when hand-written (Bob's Jump).
- Bjorn plays every spell in character, as a cook. Other players will want the same kind of roleplay touch.

At the table Ian plays in the moment: he reads the situation, picks a spell for its shape and effect, and swaps its
damage type for the best result (his subclass feature). Plans help, but dice decide; the sheet must make the moment
fast, not script it.

## 2. Goals, non-goals, anti-goals

**Goals**

1. A prepared caster's prepared spells appear on the Actions tab with the features, in their timing groups, the way
   equipped weapons appear as attacks.
2. Every spell's attack roll, save, damage dice (with upcast and cantrip scaling) and duration come from DDB.
3. Prepared state and named loadouts live on the sheet, with preparing tied to rests and planning possible any time.
4. One reusable "Up now" mechanism shows what is active, with timers in combat rounds, for spells, features and items.
5. Players can give any entry their own name and a line of flavor.
6. Bjorn's damage-type swap works at cast time, as a module.

**Non-goals (later designs)**

- Weapon attacks and class actions compiled from DDB for martial characters. A feature becomes an action entry only
  when its row has a Default Timing, and new rows have none. That is the next design.
- Full class spell lists, so Clerics, Druids, Paladins, Rangers and Artificers can prepare on the sheet (section 3).
  Its own design.
- Building on the sheet: level-ups, adding spells or items. DDB stays the builder.
- Tracking effects on other creatures in detail (their HP, saves). An effect card can name a target; that is all.

**Anti-goals (it fails even if it works)**

- The sheet blocks a play. Every rule warns and never refuses (house style; see the turn planner).
- Preparing becomes something to do in a hurry at a rest while the table moves on.
- The action list bloats past usefulness: unprepared spells on it, or no way to hide spells.
- The sheet shows something the character does not have, or silently keeps a loadout or play that names a spell that
  has left the book.
- Text that cannot be read in either light or dark theme (a mockup of the effect cards failed this way).

## 3. Who it serves

Every spellcaster, on both kinds of sheet: **live** sheets (Bjorn, Toki, Bob, Dyp) and **standalone** sheets that
friends use (they save on the device and send changes back as a `sheet-edits/1` file; Taz's is planned). Ian chose
both in this design.

Every caster prepares spells: a wizard from a spellbook, a cleric or paladin by prayer. What differs is where the
choices come from and when they can change. **The class decides** (Ian, 2026-11-08), not which DDB field holds the
number:

| Kind | Classes | Choices come from | Changing them (2024) |
|---|---|---|---|
| Spellbook | Wizard (Bjorn) | the spellbook: spells learned from level-ups, scrolls and scribing; all in the export | any, after a long rest |
| Whole class list | Cleric, Druid, Paladin (Toki), Ranger, Artificer (Bob) | the entire class list, every spell up to the highest level they can cast; no learning or scribing | after a long rest (Cleric, Druid any; Paladin, Ranger one) |
| Chosen at level-up | Bard, Sorcerer, Warlock (Dyp) | only the spells chosen at level-up | at a level-up (DDB's side) |

- **The limit is always the prepared limit**, whichever field DDB stores it in: Wizard and Artificer in
  `levelPreparedSpellMaxes` (Bjorn 17, Bob 4), Paladin in `levelSpellKnownMaxes` (Toki 12: how many he can have
  prepared at once). The parser reads whichever is present for the class.
- **Subclass and feature spells** (an Oath's or a Domain's, often from other classes' lists) are always prepared and
  never count toward the limit (`alwaysPrepared`).
- **To confirm later:** that Bards and Sorcerers work like Warlocks here. Ian will check with a Sorcerer or Bard
  character.

**In this design:**

- **Spellbook casters** prepare on the sheet: prepared state, the Prepare screen and loadouts (4.2, 4.5).
- **Whole-class-list casters** cannot prepare on the sheet yet: a DDB export holds only the spells already chosen
  (Bob's Artificer export has 6, Toki's Paladin export his 12, not the class lists), so there is nothing new to
  offer. Their prepared spells come from DDB's flags (with no flags set, as for Toki, every listed spell is
  prepared); they re-prepare in DDB and sync. A follow-up design adds full class spell lists (for
  example from the 2024 SRD, which is openly licensed, core spells only) so they can prepare on the sheet (Ian's
  choice, 2026-11-08).
- **Chosen-at-level-up casters:** every listed spell is prepared; no Prepare screen, nothing to choose between.

Every caster's Actions tab gains its spells (Ian: yes, every caster). Toki's numbers and plays must not change.
Non-casters are unaffected.

## 4. The parts

### 4.1 Spell data compiled from DDB

The compiler fills each spell entry's `spell` block (sheet-data `{lvl, range, conc, save, attack, free, effect, turn,
dice, note}`, docs/sheet-data.md) from the row's DDB definition when the row's `## Sheet defaults` does not set the
field. Sheet defaults and character overrides keep winning, so Toki's and Bob's hand-made values stay as they are.

From the definition (`raw`), as seen in Bjorn's export:

- **Attack:** `requiresAttackRoll: true` (Ray of Frost, Chromatic Orb) → `attack: true`.
- **Save:** `requiresSavingThrow: true` with `saveDcAbilityId` (1 STR … 6 CHA; Fireball has 2) → `save: "DEX"`.
- **Damage dice:** `modifiers[]` of `type: "damage"`: `die.diceCount`/`diceValue`, plus `die.fixedValue` (Magic
  Missile's +1), damage type in `subType`.
  - `scaleType: "spellscale"`: `atHigherLevels.higherLevelDefinitions[].dice` is the per-slot-level increase
    (Fireball +1d6 per level above 3rd) → `dice.per`.
  - `scaleType: "characterlevel"` (cantrips): the definitions give the dice at character levels 5, 11, 17 (Ray of
    Frost 1d8 → 2d8 → 3d8 → 4d8); the compiler picks the tier for the character's level.
  - Several damage modifiers with different types and the same dice (Chromatic Orb's six) mean "pick a type": the
    entry carries the dice once and the list of types.
  - Several damage modifiers with **different dice** (Ice Storm 2d10 bludgeoning + 4d6 cold, both dealt; Bigby's
    Hand 5d8 force or 4d6 bludgeoning, different uses; Ice Knife 1d10 piercing on the hit, then 2d6 cold on a save)
    cannot be told apart in the export. They are carried as **separate parts**, each shown and rolled on its own,
    never summed and never averaged together; the rules text says how they combine. This is an additive field
    beside today's single-formula `spell.dice`, which stays for one-part spells.
  - Healing spells: their bonus modifiers for hit points → `dice.kind: "heal"`.
  - Anything that does not fit (Magic Missile's extra darts per level are a count, not dice) keeps the base dice and
    shows the scaling in the rules text. Better a correct base number than a wrong scaled one.
- **Duration:** `duration.durationType` (Instantaneous, Time, Concentration, …) with `durationInterval` and
  `durationUnit` (Round, Minute, Hour, Day) → a new `duration` field on the spell block, e.g.
  `{text: "8 hours", rounds: 4800}` (6-second rounds). Instantaneous has none.
- **Concentration:** already compiled (`conc`).

Spells that roll to hit, or deal damage through a save, also go into the Attacks table (4.3).

**War Caster:** the DDB modifier `advantage` / `constitution-saving-throws` whose restriction mentions concentration
(Bjorn's War Caster) compiles to the existing `concAdvantage` field, so the concentration bar's "Roll CON save" rolls
with advantage. Today this field is only ever hand-set.

### 4.2 Prepared spells

The sheet-side prepared list and its limit apply to spellbook casters (section 3). Whole-class-list casters use DDB's
flags (below) and the same "prepared reaches the action list" rule; chosen-at-level-up casters have every listed
spell prepared.

- **Where it lives:** the character's Live State gains `prepared: [entryKey]`. The sheet writes it; nothing else does.
- **Starting list from DDB:** DDB's `prepared` flags are real in current exports (Bjorn's marks 16 of his 17:
  Shield, Fireball, Counterspell…; Bob's marks 4 of 4). The parser carries them and the compiler writes them to
  Sheet Data. Until the player saves a prepared list on the sheet, the sheet uses DDB's. They are also offered on
  the Prepare screen as a ready-made "From D&D Beyond" loadout. Once the player has prepared on the sheet, a later
  sync never overrides that; the sheet owns it. The "prepared is always false" lie in CLAUDE.md,
  `docs/guides/ddb-export.md` and `src/ddb/checks.mjs` is outdated: the check stays for an export where every flag
  is false, and the docs get corrected (CLAUDE.md with Ian's OK).
- **The limit** comes from DDB: `classes[].definition.spellRules.levelPreparedSpellMaxes[level]` (17 at Wizard 13).
  The parser carries it and the compiler writes `spellcasting.preparedMax` (per class for a multiclass caster).
- **Always prepared, never counted:** cantrips, `alwaysPrepared` spells (Fey Touched's Misty Step and Silvery
  Barbs, subclass and domain spells), and free casts.
- **Rituals:** a Wizard can cast a ritual spell from the book without preparing it (Ritual Adept). Ritual spells
  that are not prepared still show on the Spells tab as castable as a ritual, never on the action list. This is
  Wizard-only (from the Ritual Adept feature); other 2024 classes ritual-cast only prepared spells.
- **Neither a sheet list nor DDB flags:** every spell counts as prepared, which is today's behaviour, and the Spells
  tab shows a one-line nudge to prepare.
- **Over the limit:** a warning with the count, never a block.

"Prepared" is to a spell what "equipped" is to a weapon: it decides what reaches the action list.

### 4.3 Spells on the Actions tab (Ian chose layout A)

- Prepared spells and cantrips appear in the Actions tab's timing groups (Action, Bonus Action, Reaction, Other)
  beside features, each with a SPELL tag showing its level ("Cantrip", "1st"). Shield sits under Reactions, Misty
  Step under Bonus Actions.
- Spells that roll to hit, or deal damage through a save, also join the **Attacks** table with to-hit or save and DC,
  range and damage dice: Ray of Frost +13 3d8 cold; Chromatic Orb +13 3d8 (pick type); Fireball DEX 20 8d6 fire.
  This replaces DDB's "show as attack" workaround.
- A **"Spells: on"** filter chip hides every spell from the tab. It is remembered per viewer (browser storage is
  fine; it is a convenience).
- Free casts show their uses left ("Free 1/1"), as the Spells tab does today.
- The Turn tab's "Everything Bjorn can do" list also respects prepared (Ian agreed). The planner warns, never blocks,
  if a saved play uses a spell that is not prepared.

### 4.4 The Spells tab

- **Level chips:** All, Cantrips, 1st … up to the highest level the character can cast. One level at a time or all.
- **"Prepared only"** chip.
- A **Prepare** button opens the Prepare screen (4.5) at any time.
- Prepared spells are marked; the slots row for the shown level stays at the top.

### 4.5 The Prepare screen and loadouts (Ian chose layout B)

A full-width screen: **loadouts** on one side, the **book** on the other.

- **Planning, any time:** open it from the Spells tab whenever you like. Build, edit, rename and delete loadouts at
  your own pace. Planning never changes what is prepared now. Ian's words: he wants to plan, not be rushed during a
  rest while everyone else moves on.
- **A loadout** is a name and a list of spell keys. The player builds their own; the only ready-made one is "From D&D
  Beyond" (DDB's prepared flags, 4.2). (The five in Bjorn's old Grimoire page are a starting idea for Ian, not data
  to import.)
- **The book side:** the level chips, every spell in the book with a tick box, the count against the limit, and a
  mark on each spell changed from the loadout being edited.
- **Honesty:** only spells in the book can be ticked. A loadout naming a spell no longer in the book shows a warning
  ("Loadout names Lightning Bolt, which is no longer in the book"); the missing spell is dropped only when the player
  says so.
- **Queue for the next long rest:** "Prepare at next long rest" marks one loadout (Live State
  `preparedQueue: loadoutId`).
- **Long Rest panel:** offers "Review prepared spells" before the rest is finished. If a loadout is queued, it shows
  "Prepare *Dungeon Standard* (17 spells)" as one click, with Review beside it.
- **Short rest:** a feature that lets the character swap prepared spells on a short rest (the 2024 Wizard's Memorize
  Spell: one spell) offers "Swap one prepared spell" on the Short Rest panel: the same screen, limited to that many
  swaps. Characters without such a feature do not get it.
- **Applying outside a rest** works, with a warning that it normally happens after a long rest.

### 4.6 "Up now": active effects, rounds and opening moves

One reusable mechanism, like an MMO buff bar with timers.

- **Effect cards** under the concentration bar, one per active effect: the entry's (flavor) name, one line of what it
  does, and time left with a meter. Kinds, each with its own color from the sheet's theme tokens (light and dark):
  - concentration (also the existing concentration bar),
  - on you (Mage Armor: AC 14, 8 hours),
  - placed in the world (Fog Cloud: 20-ft sphere, heavily obscured; Manifest Mind: out, 60 ft away),
  - on a target (Elemental Bane on the ogre), with an optional target label the player types.
- **Where effects come from:**
  - **Spells:** any spell with a duration adds a card when cast, automatically, from the compiled `duration` (4.1).
    The kind follows a simple rule from the DDB definition (range origin Self → on you; a point or area → placed;
    a creature target → on a target), and a row's Sheet defaults can override it.
  - **Features and items** opt in through their row's Sheet defaults (Manifest Mind: placed, until dismissed, shows
    its casts left from its resource). Bob's hand-written Jump effect keeps working; the existing `effects` list and
    `spell.effect` links are the start of this mechanism, not a second one.
- **Combat rounds:** "Start combat" shows a round counter; "Next round" ticks every timer down by one round (6 s);
  "End combat" hides it. Outside combat, timers show their duration as text and nothing ticks. When a timer reaches
  zero the card says it has ended and stays until the player dismisses it; the sheet never silently removes one.
- **Rests:** a short rest ends effects whose duration has run out by then (1 hour = the rest itself); a long rest
  clears all (today's behaviour).
- **Concentration warnings** stay and cover cards: "Casting Elemental Bane ends your concentration on Fog Cloud".
- **Cooldowns:** a card can say what it blocks until it ends ("ready again when this ends"), so a feature that is
  used up until a timer runs out reads like a cooldown. Nothing more is needed now.
- **Opening moves:** a short per-character checklist the player sets once (entry keys or free text: "Mage Armor is
  up", "Manifest Mind", "Hold a 1st-level slot for Shield", "Absorb Elements ready"). It shows when the player
  presses Start combat, with items already up ticked.

### 4.7 Flavor names and lines

- Any entry (spell, feature, item, action) can carry the player's own **name** and one **line** of how they do it.
- Display: the flavor name large, the rules name and level smaller underneath ("Flambé" / "Fireball · 3rd-level
  evocation"), the line under that. Blank means plain rules, so characters whose players do not want this see no
  change.
- Shown everywhere the entry appears: Actions and Spells tabs, Turn plan, saved plays, effect cards. Search matches
  both names.
- **Entry keys never change** with a flavor name, so plays, loadouts and Live State keep working.
- The player edits them on the sheet, from the entry's rules panel.
- For Bjorn, Clyde can draft cook-flavored names and lines from his concept (for example Grease as kitchen grease,
  Cloud of Daggers as a cloud of cleavers, Bigby's Hand as a giant oven mitt) for Ian to edit.

### 4.8 Order of Scribes damage swap (a module: Bjorn only)

Awakened Spellbook: when a wizard spell is cast with a spell slot, its damage type can be replaced by a type that
appears in another spell in the book **of the same level as the slot spent**. Cantrips (no slot) and scroll casts
cannot swap.

- When a damage spell is cast with a slot (from the Spells tab, the Actions tab or a plan step), the cast shows the
  palette for that slot level as chips, the spell's own type first. The roll label carries the chosen type ("8d6
  cold"). Upcasting changes the palette (a 5th-level Fireball picks from 5th-level spells).
- The palette is built from the damage types of **every spell in the book** at that level, prepared or not: donor
  spells earn their place unprepared (Bjorn's Phantasmal Force, Spirit Shroud, Sickening Radiance).
- A spell with several damage parts (Ice Storm, Ice Knife) lets the player pick which part to swap; the first part
  is the default.
- It lives in a module (`docs/modules.md`), listed in Bjorn's config; nothing in the engine knows about Scribes.
  Bjorn's current palette, for the builder's tests: 1st acid, cold, fire, lightning, poison, thunder, force,
  piercing, bludgeoning; 7th none.

## 5. Data and formats

All additions; no field changes meaning, so `sheet-data/1`, `sheet-state/1` and `sheet-plays/1` stay at version 1.

- **Sheet Data:** `spell.attack`, `spell.save`, `spell.dice` (compiled, as in 4.1), `spell.duration`,
  `spellcasting.preparedMax`, `concAdvantage`, effect kinds; ritual flag if not already present.
- **Live State:** `prepared`, `preparedQueue`, combat round, and per-effect timing. Today `effects` is a map of
  `id → true`; timers need a start and end, so add timing beside it rather than changing what `effects` means.
- **Sheet Data, also:** each spell's DDB `prepared` flag (4.2) and the separate damage parts (4.1).
- **The player's own sheet data** (loadouts, flavor, opening moves) is authored on the sheet and must follow the
  character between devices. My call: keep it on the Saved Plays page, which the sheet already reads and writes and
  which holds the same kind of player-authored data, as new fields beside `plays` (`loadouts`, `flavor`,
  `openingMoves`). The builder may give it its own page instead if that is cleaner; either way it is written only by
  the sheet, like Live State. **Every path that reads and rewrites that page must keep fields it does not know**:
  today the live sheet's plays loader and `merge-edits` keep only `{schema, plays}`, which would wipe the new data.
- **Standalone sheets (in scope):** prepared spells, loadouts, flavor, opening moves and effect timers all work on a
  standalone sheet, saved on the device like its other state. The `sheet-edits/1` export carries them back, and
  `scripts/merge-edits.mjs` merges them into Live State and the Saved Plays page with the same who-changed-what
  rules it uses for plays today. A standalone sheet built before this ships must still import its old export.
- Docs to update: `docs/sheet-data.md`, the JSON schemas in `schema/` (including `sheet-edits-1.json`),
  `docs/modules.md` for the new module, `docs/guides/ddb-export.md` (the `prepared` lie).

## 6. Constraints

- Notion is the source of truth; never hand-edit Sheet Data or Live State (CLAUDE.md).
- Character-specific behaviour goes in a module, never the engine (4.8).
- Intent vocabulary is fixed (Damage, Control, Buff, Debuff, Protect, Heal, Move, Reveal, Utility).
- D&D 2024 rules; 2014 content keeps its chip.
- Warn, never block.
- Phone width: no horizontal scroll at 360 px; the Prepare screen stacks its two sides.
- Every color from the sheet's theme tokens, readable in light and dark.
- `npm run test:unit` and `npm test` before publishing; Toki's and Bob's parity tests must still pass.
- Republishing a live sheet needs Ian's explicit OK.

## 7. Suggested order

Each step is useful on its own:

1. Spell data from DDB (4.1) and spells on the Actions tab plus the Spells tab level chips (4.3, 4.4).
2. Prepared state, the Prepare screen, loadouts and the rest hooks (4.2, 4.5).
3. Up now, combat rounds, opening moves, War Caster (4.6, 4.1).
4. Flavor names and lines (4.7), then Clyde's draft for Bjorn.
5. The Scribes swap module (4.8).

Standalone support (5) goes with each step, not after: each new piece of player state is carried by the
`sheet-edits/1` export and `merge-edits` in the same step that adds it.

## 8. Left to the builder

- Component structure, file layout, test cases, and exact wording of buttons and warnings.
- How effect cards and the round counter fit the header on a phone.
- Whether loadouts, flavor and opening moves share the Saved Plays page or get their own (5).
- The exact rule for an effect's kind (4.6), within "simple, overridable per row".

## 9. My calls, for Ian to check

- DDB's `prepared` flags seed the prepared list until the player prepares on the sheet, and become a "From D&D
  Beyond" loadout. After that the sheet owns the list and syncs never override it.
- The kind of caster is decided by class, using a fixed class-to-kind table from the 2024 rules (section 3), and the
  prepared limit is read from whichever DDB field holds it for that class. The 2024 rules for how many spells may
  change at a long rest are shown as a warning, never enforced.
- With neither a sheet list nor DDB flags, everything counts as prepared, with a nudge.
- Spells with several damage parts are rolled part by part, never summed; Scribes swaps the part the player picks.
- Unprepared ritual casting is Wizard-only (Ritual Adept).
- Free casts, cantrips and always-prepared spells never count toward the limit.
- Unprepared ritual spells stay castable as rituals on the Spells tab only.
- The Prepare screen opens any time for planning; applying outside a rest only warns.
- The queue is for long rests; short-rest swaps exist only where a feature grants them.
- Expired effect cards stay until dismissed.
- Player-authored data (loadouts, flavor, opening moves) lives with Saved Plays.
- Magic Missile's darts and similar count-based scaling show in rules text, not in the dice.
