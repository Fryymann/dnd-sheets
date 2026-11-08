# Feature review

The sync triages features; it does not design support for them. One review per feature serves every character who has
it. For the rules around it see [sync-rules.md](sync-rules.md).

## The `Sheet Support` property

A select on the Features and Feats databases (`SHEET_SUPPORT` in `src/sync/record.mjs`). A new row starts at
`Unreviewed`.

| Value | Meaning |
| --- | --- |
| `Unreviewed` | Not looked at yet. The default. |
| `Nothing needed` | The sheet already serves it: passive text, or an entry in the action list. |
| `Resource` | A counted use that resets on a rest, fitting the existing `resources` shape. |
| `Per-turn pool` | A quantity that refills each turn and is split between uses. Needs a design decision. |
| `Module candidate` | Changes what the character can do depending on tracked state. Needs a design and a plan. |
| `Module built` | Done: a module under `src/modules/` covers it (`docs/modules.md`). |

## Which features are candidates

The plan's Review candidates (`review` in the plan JSON): features and feats whose row is created in this sync, plus
rows new to this character whose `Sheet Support` is still `Unreviewed`. A row the character already had is not offered
again. **Locked features are candidates too** (marked "locked"): triaging them ahead of time means a level-up rarely
brings a surprise.

## Triage

Decide each candidate from its rules text, propose a value with a one-line reason, and put the whole list to Ian as
**one batch at the end of the run**, not one question each. Record his answers in the decisions file's `review` map; the
apply writes them.

- **Nothing needed.** Passive text, or something the entry list already shows well. A once-per-turn rider shown as an
  entry is enough.
- **Resource.** A counted use that resets on a rest, matching `resources` (`{id, name, max, reset, srRegain?}`):
  ki or focus points, superiority dice, Channel Divinity. If the export has `limitedUse`, the maximum is already
  known.
- **Per-turn pool.** A quantity that refills each turn and is split between uses. Resources today only reset on
  rests, so this needs a design decision.
- **Module candidate.** The feature changes what the character can do depending on tracked state.

## Worked examples

- **Cunning Strike (Rogue): Per-turn pool.** Sneak Attack dice are committed to effects, and the rest go to damage.
  The sheet would have to track dice per turn.
- **Portal Leap (Bob): Module candidate.** What Bob can do on a turn depends on tracked state, but today it exists only
  as the hand-made extra entry `act:portal-jump` (see `docs/imports/2026-11-08-bob.md`), with no module behind it.
- **Toki's mount features: Module built.** Being mounted is tracked state, and the mount's options for the turn are
  offered. The `mounts` and `dragon-rider` modules do this.
- **Wizard spellbook (Bjorn): Module candidate.** The spellbook has several layers, and prepared state cannot be
  read from DDB. The sheet lists every spell the Wizard has; the spellbook
  needs its own design.
- **Soulknife psionic energy dice (Dyp): Resource or Module candidate.** Counted dice that reset on rests are a
  Resource; if spending them changes what the character can do, it is a module. Decide with Ian.

Expected but unconfirmed first candidates: Dyp's Cunning Strike and Soulknife dice. Confirm them from the real run.

Bjorn's run (2026-11-08) settled the Order of Scribes: **Manifest Mind** and **One with the Word** are Module
candidates (the manifested mind is tracked state; casting from its space and dismissing it to absorb damage depend on
it), and the Wizard's **Spellcasting** row carries the spellbook Module candidate. Awakened Spellbook, Master Scrivener,
Arcane Recovery and Signature Spells are Resources.

## From candidate to design

Triage writes a label and stops. For each `Resource`, `Per-turn pool` or `Module candidate` Ian wants built:

1. The import report lists it with the characters who have it.
2. Ian picks it. It goes through its own design conversation and plan (`docs/modules.md` for how a module is added).
3. When it ships, set the feature's `Sheet Support` to `Module built` (or leave `Resource` once the resource exists).

Creatures (Bjorn's two Goats, one named "Tom") are noted in the report as review items. There is no Creatures database and
no `Sheet Support` for them; they wait for a later mounts and companions design.
