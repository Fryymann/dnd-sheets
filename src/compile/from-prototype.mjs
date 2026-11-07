// Sheet data straight from a prototype Build Data page (toki-sheet/2), with no DDB import: every entry is an
// extra entry and every value comes from the prototype. Used for Bob's test fixture (no export yet) and as the
// reference side of the parity test.
import { planMigration, buildIndex } from "../import/migrate.mjs";
import { compile } from "./compile.mjs";

export function sheetDataFromPrototype(proto, { character, extras = null, now = new Date() }) {
  const plan = planMigration(proto, buildIndex({ spells: [], features: [], feats: [], items: [] }), { extras });
  const ddb = {
    characterId: 0, identity: proto.identity, abilities: proto.abilities, prof: proto.prof, classes: [], saveProf: proto.saveProf, skills: proto.skills,
    hp: { max: proto.hp.max, dice: proto.hp.dice || [{ die: proto.hp.hitDie, n: proto.hp.hitDice }] }, speed: proto.speed, slots: proto.spellcasting.slots,
    spells: [], items: [], feats: [], features: [], actions: [], training: {}, bonuses: [], senses: [], currency: proto.currency,
  };
  const fixes = [...plan.fixes,
    { path: "inventory", value: proto.inventory, why: "From the prototype." },
    { path: "spellcasting.ability", value: proto.spellcasting.ability, why: "From the prototype." },
    { path: "hp.hitDie", value: proto.hp.hitDie, why: "From the prototype." },
    { path: "hp.hitDice", value: proto.hp.hitDice, why: "From the prototype." },
    { path: "features", value: proto.features.filter((f) => !f.passive || !(f.intent || []).length), why: "From the prototype." }];
  const custom = { overrides: plan.overrides, extraEntries: plan.extraEntries, fixes, modules: plan.modules, notes: {} };
  return compile({ build: { schema: "character-build/1", ddb, custom }, rows: {}, character, now });
}
