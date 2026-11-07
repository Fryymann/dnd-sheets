// Regenerates tests/fixtures/<slug>/sheet-data.json for the Playwright tests.
//   toki: real path — DDB export fixture + prototype migration + compile.
//   bob:  synthesized from his prototype Build Data (no DDB export yet); replace with the real path once imported.
import { readFileSync, writeFileSync } from "node:fs";
import { parseExport } from "../src/ddb/parse-export.mjs";
import { planMigration, buildIndex } from "../src/import/migrate.mjs";
import { compile } from "../src/compile/compile.mjs";
import { rowsFrom } from "../test/unit/rows-fixture.mjs";

const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const now = new Date("2026-11-07T12:00:00Z");
const out = (slug, sd) => { writeFileSync(`tests/fixtures/${slug}/sheet-data.json`, JSON.stringify(sd, null, 1) + "\n"); console.log(slug, sd.entries.length, "entries"); };

{ // toki
  const parsed = parseExport(json("tests/fixtures/ddb/toki-2026-08-13.json"));
  const pairs = (db) => parsed.definitions[db].map((d) => [d.name, d.ddbKey]);
  const plan = planMigration(json("tests/fixtures/toki/build.json"), buildIndex({ spells: pairs("spells"), features: pairs("features"), feats: pairs("feats"), items: pairs("items") }),
    { ddb: parsed.ddb, extras: json("tests/fixtures/toki/extras.json") });
  const custom = { overrides: plan.overrides, extraEntries: plan.extraEntries, fixes: plan.fixes, modules: plan.modules, notes: {} };
  out("toki", compile({ build: { schema: "character-build/1", ddb: parsed.ddb, custom }, rows: rowsFrom(parsed.definitions, plan.defaults), character: json("characters/toki.json"), now }));
}
{ // bob
  const proto = json("tests/fixtures/bob/build.json");
  const plan = planMigration(proto, buildIndex({ spells: [], features: [], feats: [], items: [] }), {});
  const ddb = {
    characterId: 0, identity: proto.identity, abilities: proto.abilities, prof: proto.prof, classes: [], saveProf: proto.saveProf, skills: proto.skills,
    hp: { max: proto.hp.max, dice: proto.hp.dice }, speed: proto.speed, slots: proto.spellcasting.slots, spells: [], items: [], feats: [], features: [], actions: [],
    training: {}, bonuses: [], senses: [], currency: proto.currency,
  };
  const fixes = [...plan.fixes,
    { path: "inventory", value: proto.inventory, why: "Synthesized fixture: no DDB export for Bob yet." },
    { path: "spellcasting.ability", value: proto.spellcasting.ability, why: "Synthesized fixture." },
    { path: "hp.hitDie", value: proto.hp.hitDie, why: "Synthesized fixture." },
    { path: "hp.hitDice", value: proto.hp.hitDice, why: "Synthesized fixture." },
    { path: "features", value: proto.features.filter((f) => !f.passive || !(f.intent || []).length), why: "Synthesized fixture." }];
  const custom = { overrides: plan.overrides, extraEntries: plan.extraEntries, fixes, modules: plan.modules, notes: {} };
  out("bob", compile({ build: { schema: "character-build/1", ddb, custom }, rows: {}, character: json("characters/bob.json"), now }));
}
