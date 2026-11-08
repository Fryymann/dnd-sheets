# Prototype migration review

Run 2026-11-08T03:11:49.092Z for toki, bob.

Tick **Reviewed** on each game-data row whose defaults look right, or tell Clyde what to change.

## Row defaults

| Row | Timing | Intent | Sheet defaults | Written |
| --- | --- | --- | --- | --- |
| Light | Action | Utility | `{}` | yes |
| Resistance | Action | Protect | `{"spell":{"conc":true}}` | yes |
| Spare the Dying | Action | Heal | `{}` | yes |
| Bless | Action | Buff | `{"spell":{"conc":true}}` | yes |
| Command | Action | Control | `{"spell":{"save":"WIS"}}` | yes |
| Compelled Duel | Bonus Action | Control, Protect | `{"spell":{"save":"WIS","conc":true}}` | yes |
| Cure Wounds | Action | Heal | `{"spell":{"dice":{"base":"2d8","per":"2d8","mod":"INT","kind":"heal"}}}` | yes |
| Divine Favor | Bonus Action | Damage, Buff | `{"spell":{"dice":{"base":"1d4","type":"Radiant","kind":"dmg"}}}` | yes |
| Divine Smite | Bonus Action | Damage | `{"spell":{"dice":{"base":"2d8","per":"1d8","type":"Radiant","kind":"dmg","onHit":true}}}` | yes |
| Guiding Bolt | Action | Damage, Buff | `{"spell":{"dice":{"base":"4d6","per":"1d6","type":"Radiant","kind":"dmg","onHit":true},"attack":true},"planner":{"grantsAdv":true,"advNote":"Next attack against the target has Advantage"}}` | yes |
| Healing Word | Bonus Action | Heal | `{"spell":{"dice":{"base":"2d4","per":"2d4","mod":"INT","kind":"heal"}}}` | yes |
| Protection from Evil and Good | Action | Protect | `{"spell":{"conc":true}}` | yes |
| Searing Smite | Bonus Action | Damage | `{"spell":{"dice":{"base":"1d6","per":"1d6","type":"Fire","kind":"dmg","onHit":true},"save":"CON"}}` | yes |
| Shield | Reaction | Protect | `{}` | yes |
| Shield of Faith | Bonus Action | Protect | `{"spell":{"conc":true}}` | yes |
| Wrathful Smite | Bonus Action | Damage, Control | `{"spell":{"dice":{"base":"1d6","per":"1d6","type":"Necrotic","kind":"dmg","onHit":true},"save":"WIS"}}` | yes |
| Aid | Action | Heal, Buff | `{}` | yes |
| Find Steed | Action | Move, Utility | `{}` | yes |
| Searing Orb | Action | Damage, Debuff | `{"spell":{"dice":{"base":"3d4","per":"1d4","type":"Radiant","kind":"dmg","onHit":true},"save":"CON","attack":true}}` | yes |
| Shining Smite | Bonus Action | Damage, Buff | `{"spell":{"dice":{"base":"2d6","per":"1d6","type":"Radiant","kind":"dmg","onHit":true},"conc":true}}` | yes |
| Warding Bond | Action | Protect | `{}` | yes |
| Zone of Truth | Action | Reveal, Control | `{"spell":{"save":"CHA"}}` | yes |
| Aura of Vitality | Action | Heal | `{"spell":{"dice":{"base":"2d6","kind":"heal"},"conc":true}}` | yes |
| Dispel Magic | Action | Utility, Control | `{}` | yes |
| Revivify | Action | Heal | `{}` | yes |
| Spirit Guardians | Action | Damage, Control | `{"spell":{"dice":{"base":"3d8","per":"1d8","type":"Radiant","kind":"dmg"},"save":"WIS","conc":true}}` | yes |
| Aura of Purity | Action | Protect | `{"spell":{"conc":true}}` | yes |
| Banishment | Action | Control | `{"spell":{"save":"CHA","conc":true}}` | yes |
| Find Greater Steed | Other | Move, Utility | `{}` | yes |
| Guardian of Faith | Action | Damage, Control | `{"spell":{"save":"DEX"}}` | yes |
| Staggering Smite | Bonus Action | Damage, Control | `{"spell":{"dice":{"base":"4d6","per":"1d6","type":"Psychic","kind":"dmg","onHit":true},"save":"WIS"}}` | yes |
| Paladin’s Smite | Bonus Action | Damage | `{}` | yes |
| Lay On Hands | Bonus Action | Heal, Protect | `{}` | yes |
| Abjure Foes | Action | Control, Debuff | `{}` | yes |
| Animated Shield | Bonus Action | Protect | `{}` | yes |
| Divine Allegiance | Reaction | Protect | `{}` | yes |
| Charger | Rider | Damage, Control | `{"planner":{"once":true}}` | yes |
| Horn of Valhalla (Silver) | Action | Damage, Protect | `{}` | yes |
| Weapon Mastery | Passive | Control | `{}` | yes |
| Blind Fighting | Passive | Reveal | `{}` | yes |
| Aura of Protection | Passive | Protect | `{}` | yes |
| Aura of Courage | Passive | Protect | `{}` | yes |
| Radiant Strikes | Passive | Damage | `{}` | yes |
| Unyielding Spirit | Passive | Protect | `{}` | yes |
| Alert | Passive | Utility | `{}` | yes |
| Athlete | Passive | Move | `{}` | yes |
| Mage Slayer | Passive | Control | `{}` | yes |
| Mounted Combatant | Passive | Protect | `{}` | yes |
| Booming Blade | Action | Damage, Control | `{"spell":{"attack":true,"turn":false}}` | yes |
| Mage Hand | Action | Utility | `{}` | yes |
| Mending | Other | Utility | `{}` | yes |
| Disguise Self | Action | Utility | `{}` | yes |
| Faerie Fire | Action | Buff, Reveal | `{"planner":{"grantsAdv":true,"advNote":"Attacks against outlined targets have Advantage"},"spell":{"save":"DEX","conc":true}}` | yes |
| False Life | Action | Protect | `{"spell":{"dice":{"base":"2d4","flat":4,"kind":"heal"}}}` | yes |
| Jump | Bonus Action | Move | `{"spell":{"effect":"jump"}}` | yes |
| Second Wind | Bonus Action | Heal | `{}` | yes |
| Action Surge | Free | Buff | `{"planner":{"grantsAction":true}}` | yes |
| Tactical Mind | Free | Utility | `{}` | yes |
| Interception | Reaction | Protect | `{}` | yes |
| Tinker’s Magic | Action | Utility | `{}` | yes |
| Potion of Healing (Greater) | Bonus Action | Heal | `{}` | yes |
| Pipe of Smoke Monsters | Action | Utility | `{}` | yes |
| Replicate Magic Item | Other | Utility | `{}` | yes |
| Weapon Mastery | Passive | Control | `{}` | yes |
| Adventurer's Atlas | Passive | Buff, Reveal | `{}` | yes |
| Alert | Passive | Utility | `{}` | yes |

## toki

Overrides: 48. Extra entries: 20. Fixes: 12. Modules: mounts, dragon-rider.

Unmatched (kept as extra entries; no DDB definition found): none

Extra entries: `atk:dragonlance`, `atk:pole-strike`, `atk:crownguard`, `atk:throwing-axe`, `atk:javelin`, `atk:unarmed-strike`, `act:champion-challenge`, `act:turn-the-tide`, `act:divine-sense`, `act:commanding-rally`, `act:healing-surge`, `act:quick-search`, `act:reactive-strike`, `act:save-a-homie`, `act:precise-strike`, `act:guarded-mind`, `act:mount-up`, `act:scroll-guiding-bolt-6th`, `act:scroll-spirit-guardians-6th`, `act:bolstering-performance`

Fixes:

- `speed` = {"walk":30,"climb":30}: Hand-checked on the prototype sheet; the DDB export says {"walk":30}.


## bob

Overrides: 21. Extra entries: 11. Fixes: 15. Modules: atlas, tinker.

Unmatched (kept as extra entries; no DDB definition found): Friends

Extra entries: `atk:booming-blade`, `atk:blackrazor`, `atk:quarterstaff`, `atk:javelin`, `atk:unarmed-strike`, `spell:friends`, `act:cunning-diversion`, `act:leap`, `act:portal-jump`, `act:blackrazor-s-haste`, `act:create-magical-maps`

Fixes:

- `saveProf` = ["CON","STR"]: Hand-checked on the prototype sheet; the DDB export says ["CON","INT","STR"].

