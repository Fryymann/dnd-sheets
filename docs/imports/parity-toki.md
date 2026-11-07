# Parity: Toki (fixture run, 2026-11-07)

`tests/parity.spec.js` renders Toki twice with the same engine: from the new pipeline (DDB export 2026-08-13 +
prototype migration + compile) and from the prototype's hand-checked Build Data. Compared: abilities, vitals
(initiative, AC, speed, proficiency, HP), saves, skills, every attack's range/to-hit/damage, spellcasting lines.

Found and fixed:
- **Climb speed** was dropped: migration compared only `speed.walk`. It now compares the whole speed block, so
  Athlete's climb 30 ft is carried as a fix.

Allowed (tests/fixtures/toki/parity-allow.json):
- **"Stowed" tags** on Crownguard and the handaxe: DDB has them unequipped; the prototype inventory didn't track it.
  Equipped state follows DDB and the sheet's Equip toggle. All numbers are still compared.

Still to do: re-run against the fresh level-15 export once imported and migrated (the fixture export is level 14,
so today's run shows the migration's fixes cover the gap, not that DDB agrees).
