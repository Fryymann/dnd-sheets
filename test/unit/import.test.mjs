import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { importCharacter } from "../../src/import/import.mjs";
import { wrapClient } from "../../src/notion/client.mjs";
import { readJson, writeJson } from "../../src/notion/pages.mjs";
import { parseExport } from "../../src/ddb/parse-export.mjs";
import { hashOf } from "../../src/import/rows.mjs";
import { fakeNotion } from "./fake-notion.mjs";

const ids = {
  characters: "ds-characters",
  dataSources: { spells: "ds-spells", items: "ds-items", classes: "ds-classes", subclasses: "ds-subclasses", features: "ds-features", species: "ds-species", feats: "ds-feats", backgrounds: "ds-backgrounds" },
};
const envelope = () => JSON.parse(readFileSync("tests/fixtures/ddb/toki-2026-08-13.json", "utf8"));
const character = { slug: "toki", notion: { character: "char-toki" } };
const now = new Date("2026-11-07T12:00:00Z");

function setup() {
  const n = fakeNotion();
  n.seedPage("char-toki", { data_source_id: "ds-characters" }, { Name: { title: [{ text: { content: "Toki Ironlung" } }] } });
  return n;
}
const rowsIn = (n, ds) => [...n.pagesById.values()].filter((p) => p.parent.data_source_id === ds);
const rowByName = (n, ds, name) => rowsIn(n, ds).find((p) => p.properties.Name.title.map((t) => t.plain_text).join("") === name);

test("first import creates one row per definition and reports the counts", async () => {
  const n = setup();
  const parsed = parseExport(envelope());
  const r = await importCharacter(n, { character, envelope: envelope(), now, ids });
  for (const db of Object.keys(ids.dataSources)) {
    assert.equal(r.created[db], parsed.definitions[db].length, db);
    assert.equal(rowsIn(n, ids.dataSources[db]).length, parsed.definitions[db].length, db);
  }
  assert.ok(r.buildPageId);
  const build = await readJson(n, r.buildPageId);
  assert.equal(build.schema, "character-build/1");
  assert.equal(build.ddb.characterId, 123798538);
  assert.deepEqual(build.custom, { overrides: {}, extraEntries: [], fixes: [], modules: {}, notes: {} });
});

test("a new row gets an empty Sheet defaults block and the raw DDB definition", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const smite = rowByName(n, ids.dataSources.spells, "Divine Smite");
  assert.deepEqual(await readJson(n, smite.id, { heading: "Sheet defaults" }), {});
  assert.equal((await readJson(n, smite.id, { heading: "DDB definition" })).name, "Divine Smite");
  assert.equal(smite.properties["DDB Key"].rich_text[0].plain_text.length > 0, true);
});

test("game-data relations point at the right rows", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const paladin = rowByName(n, ids.dataSources.classes, "Paladin");
  const crown = rowByName(n, ids.dataSources.subclasses, "Oath of the Crown (SCAG)");
  assert.deepEqual(crown.properties.Class.relation.map((x) => x.id), [paladin.id]);
});

test("the character row gets relations and summary properties", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const row = n.pagesById.get("char-toki").properties;
  assert.equal(row.Level.number, 14);
  assert.equal(row.STR.number, 20);
  assert.equal(row.Spells.relation.length, parseExport(envelope()).ddb.spells.length);
  assert.deepEqual(row.Class.multi_select.map((o) => o.name), ["Paladin"]);
});

test("re-importing the same export writes nothing", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const before = n.writes().length;
  const r = await importCharacter(n, { character, envelope: envelope(), now: new Date("2026-11-08T00:00:00Z"), ids });
  assert.equal(n.writes().length, before, n.writes().slice(before).map((c) => c.name).join(","));
  for (const db of Object.keys(ids.dataSources)) assert.equal(r.created[db] + r.updated[db], 0, db);
});

test("custom survives a re-import that changes ddb", async () => {
  const n = setup();
  const r1 = await importCharacter(n, { character, envelope: envelope(), now, ids });
  const build = await readJson(n, r1.buildPageId);
  build.custom.overrides["spell:divine-smite"] = { intentAdd: ["Control"] };
  build.custom.fixes.push({ path: "hp.max", value: 221, why: "checked against the real sheet" });
  await writeJson(n, r1.buildPageId, build);
  const env = envelope();
  env.character.currencies.gp = 5;
  await importCharacter(n, { character, envelope: env, now, ids });
  const after = await readJson(n, r1.buildPageId);
  assert.equal(after.ddb.currency.gp, 5);
  assert.deepEqual(after.custom, build.custom);
});

test("Reviewed and Sheet defaults survive an update to the DDB part", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const smite = rowByName(n, ids.dataSources.spells, "Divine Smite");
  await n.pages.update({ page_id: smite.id, properties: { Reviewed: { checkbox: true } } });
  await writeJson(n, smite.id, { grantsAdv: false, note: "hand-made" }, { heading: "Sheet defaults" });
  const env = envelope();
  for (const g of [env.character.classSpells[0].spells, ...Object.values(env.character.spells)]) {
    for (const s of g || []) if (s.definition.name === "Divine Smite") s.definition.description = "<p>changed</p>";
  }
  const key = smite.properties["DDB Key"].rich_text[0].plain_text;
  const hash = hashOf(parseExport(env).definitions.spells.find((d) => d.ddbKey === key).raw);
  const r = await importCharacter(n, { character, envelope: env, now, ids, decisions: { acceptChanged: [{ ddbKey: key, hash }] } });
  assert.equal(r.updated.spells, 1);
  const row = rowByName(n, ids.dataSources.spells, "Divine Smite");
  assert.equal(row.properties.Reviewed.checkbox, true);
  assert.deepEqual(await readJson(n, row.id, { heading: "Sheet defaults" }), { grantsAdv: false, note: "hand-made" });
  assert.equal((await readJson(n, row.id, { heading: "DDB definition" })).description, "<p>changed</p>");
});

test("an override for a spell no longer in the export is reported as orphaned and kept", async () => {
  const n = setup();
  const r1 = await importCharacter(n, { character, envelope: envelope(), now, ids });
  const build = await readJson(n, r1.buildPageId);
  build.custom.overrides["spell:divine-smite"] = { intentAdd: ["Control"] };
  await writeJson(n, r1.buildPageId, build);
  const env = envelope();
  env.character.classSpells[0].spells = env.character.classSpells[0].spells.filter((s) => s.definition.name !== "Divine Smite");
  env.character.spells.class = env.character.spells.class.filter((s) => s.definition.name !== "Divine Smite");
  const r = await importCharacter(n, { character, envelope: env, now, ids });
  assert.ok(r.orphans.includes("spell:divine-smite"), r.orphans.join(","));
  assert.ok((await readJson(n, r1.buildPageId)).custom.overrides["spell:divine-smite"]);
});

test("a saved play step that no longer resolves is reported as orphaned", async () => {
  const n = setup();
  n.seedPage("plays-toki", { page_id: "char-toki" });
  await writeJson(n, "plays-toki", { schema: "toki-plays/1", plays: [{ id: "p", name: "P", steps: [{ k: "spell:wish" }, { k: "uni:dash" }, { k: "sep:round" }, { k: "spell:bless" }] }] });
  const r = await importCharacter(n, { character: { slug: "toki", notion: { character: "char-toki", plays: "plays-toki" } }, envelope: envelope(), now, ids });
  assert.deepEqual(r.orphans, ["spell:wish"]);
});

test("dry run makes no writes", async () => {
  const n = setup();
  const r = await importCharacter(n, { character, envelope: envelope(), now, ids, dryRun: true });
  assert.equal(n.writes().length, 0);
  assert.ok(r.created.spells > 0);
});

test("a 429 mid-import is retried and the import completes", async () => {
  const n = setup();
  n.failOnce(3, 429);
  const client = wrapClient(n, { sleep: async () => {}, perSecond: 1000 });
  const r = await importCharacter(client, { character, envelope: envelope(), now, ids });
  assert.ok(r.created.spells > 0);
});

test("orphan check uses the compiled keys: renamed keys and item actions are not orphans", async () => {
  const n = setup();
  n.seedPage("plays-toki", { page_id: "char-toki" });
  const character2 = { slug: "toki", notion: { character: "char-toki", plays: "plays-toki" } };
  await writeJson(n, "plays-toki", { schema: "sheet-plays/1", plays: [] });
  const r1 = await importCharacter(n, { character: character2, envelope: envelope(), now, ids });
  const horn = rowByName(n, ids.dataSources.items, "Horn of Valhalla (Silver)");
  await n.pages.update({ page_id: horn.id, properties: { "Default Timing": { select: { name: "Action" } } } });
  const loh = rowByName(n, ids.dataSources.features, "Lay On Hands"); // migration gives it a Default Timing
  await n.pages.update({ page_id: loh.id, properties: { "Default Timing": { select: { name: "Bonus Action" } } } });
  const build = await readJson(n, r1.buildPageId);
  build.custom.overrides["act:lay-on-hands"] = { key: "act:lay-on-hands-pool" };
  await writeJson(n, r1.buildPageId, build);
  await writeJson(n, "plays-toki", { schema: "sheet-plays/1", plays: [{ id: "p", name: "P", steps: [{ k: "act:lay-on-hands-pool" }, { k: "act:horn-of-valhalla-silver" }, { k: "act:lay-on-hands" }] }] });
  const r = await importCharacter(n, { character: character2, envelope: envelope(), now, ids });
  assert.deepEqual(r.orphans, ["act:lay-on-hands"], "only the pre-rename key is gone");
});
