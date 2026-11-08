// Aliases, Sheet Support, Locked Features and the changed-row gate in the importer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { importCharacter } from "../../src/import/import.mjs";
import { readJson } from "../../src/notion/pages.mjs";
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
const textOf = (p, name) => (p.properties[name]?.rich_text || []).map((t) => t.plain_text ?? t.text.content).join("");
const rt = (s) => ({ rich_text: [{ type: "text", text: { content: s } }] });
const smiteChanged = () => {
  const env = envelope();
  for (const g of [env.character.classSpells[0].spells, ...Object.values(env.character.spells)]) {
    for (const s of g || []) if (s.definition.name === "Divine Smite") s.definition.description = "<p>changed again</p>";
  }
  return env;
};

test("a row whose DDB Aliases holds the export's key is used: no create, relation points at it", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const feature = parseExport(envelope()).ddb.features[0];
  const row = rowsIn(n, "ds-features").find((p) => textOf(p, "DDB Key") === feature.key);
  await n.pages.update({ page_id: row.id, properties: { "DDB Key": rt("features|other"), "DDB Aliases": rt(`features|zzz ${feature.key}`) } });
  const before = rowsIn(n, "ds-features").length;
  const r = await importCharacter(n, { character, envelope: envelope(), now, ids });
  assert.equal(rowsIn(n, "ds-features").length, before);
  assert.equal(r.created.features, 0);
  assert.equal(textOf(n.pagesById.get(row.id), "DDB Key"), "features|other", "the primary key is not overwritten");
  assert.ok(n.pagesById.get("char-toki").properties.Features.relation.some((x) => x.id === row.id));
});

test("new Features and Feats rows start as Sheet Support Unreviewed; existing rows' value is never written", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  for (const ds of ["ds-features", "ds-feats"]) for (const p of rowsIn(n, ds)) assert.equal(p.properties["Sheet Support"].select.name, "Unreviewed", ds);
  assert.equal(rowsIn(n, "ds-spells")[0].properties["Sheet Support"], undefined);
  const feat = rowsIn(n, "ds-feats")[0];
  await n.pages.update({ page_id: feat.id, properties: { "Sheet Support": { select: { name: "Resource" } } } });
  const start = n.writes().length;
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  assert.equal(n.writes().length, start);
  assert.equal(n.pagesById.get(feat.id).properties["Sheet Support"].select.name, "Resource");
});

test("the character row's Locked Features relation comes from ddb.lockedFeatures", async () => {
  const n = setup();
  const locked = parseExport(envelope()).ddb.lockedFeatures;
  assert.ok(locked.length > 0);
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const got = n.pagesById.get("char-toki").properties["Locked Features"].relation.map((x) => x.id).sort();
  const want = locked.map((l) => rowsIn(n, "ds-features").find((p) => textOf(p, "DDB Key") === l.key).id).sort();
  assert.deepEqual(got, want);
});

test("without decisions an existing row whose hash changed is held back and reported", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const smite = rowByName(n, ids.dataSources.spells, "Divine Smite");
  const oldHash = textOf(smite, "DDB Hash");
  const start = n.writes().length;
  const r = await importCharacter(n, { character, envelope: smiteChanged(), now, ids, decisions: null });
  assert.equal(r.updated.spells, 0);
  assert.equal(textOf(n.pagesById.get(smite.id), "DDB Hash"), oldHash);
  assert.deepEqual(r.pendingChanged.map((x) => [x.db, x.name]), [["spells", "Divine Smite"]]);
  assert.ok(r.pendingChanged[0].ddbKey);
  assert.equal(n.writes().slice(start).filter((c) => c.name === "pages.update" && c.args.page_id === smite.id).length, 0);
});

test("a held-back row also keeps its other property changes (Classes growing)", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const smite = rowByName(n, ids.dataSources.spells, "Divine Smite");
  await n.pages.update({ page_id: smite.id, properties: { Classes: { multi_select: [] } } });
  await importCharacter(n, { character, envelope: smiteChanged(), now, ids });
  assert.deepEqual(n.pagesById.get(smite.id).properties.Classes.multi_select, []);
});

test("acceptChanged for the row's key lets the update through", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const smite = rowByName(n, ids.dataSources.spells, "Divine Smite");
  const key = textOf(smite, "DDB Key");
  const hash = hashOf(parseExport(smiteChanged()).definitions.spells.find((d) => d.ddbKey === key).raw);
  const r = await importCharacter(n, { character, envelope: smiteChanged(), now, ids, decisions: { acceptChanged: [{ ddbKey: key, hash }] } });
  assert.equal(r.updated.spells, 1);
  assert.deepEqual(r.pendingChanged, []);
  assert.equal((await readJson(n, smite.id, { heading: "DDB definition" })).description, "<p>changed again</p>");
});

test("acceptChanged whose hash is not the export definition's (a stale decisions file) refuses before any write", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const key = textOf(rowByName(n, ids.dataSources.spells, "Divine Smite"), "DDB Key");
  const start = n.writes().length;
  await assert.rejects(importCharacter(n, { character, envelope: smiteChanged(), now, ids, decisions: { acceptChanged: [{ ddbKey: key, hash: "0123456789abcdef" }] } }),
    (e) => e.message.includes("Divine Smite") && e.message.includes("0123456789abcdef") && /stale|re-plan/i.test(e.message));
  assert.equal(n.writes().length, start);
});

test("a character relation of more than 100 ids is refused before any write, naming the relation and count", async () => {
  const n = setup();
  const env = envelope();
  const one = env.character.classSpells[0].spells[0];
  const clones = Array.from({ length: 101 }, (_, i) => ({ ...structuredClone(one), definition: { ...structuredClone(one.definition), id: 900000 + i, definitionKey: `spells|clone-${i}`, name: `Clone ${i}` } }));
  env.character.spells.feat = [...(env.character.spells.feat || []), ...clones];
  const want = new Set([...parseExport(env).ddb.spells.map((s) => s.key)]).size;
  assert.ok(want > 100);
  await assert.rejects(importCharacter(n, { character, envelope: env, now, ids }), (e) => e.message.includes("Spells") && e.message.includes(String(want)) && e.message.includes("100"));
  assert.equal(n.writes().length, 0);
});

test("a near-match key with no link or separate decision refuses before writing, naming the definition", async () => {
  const n = setup();
  const def = parseExport(envelope()).definitions.spells.find((d) => d.name === "Divine Smite");
  await assert.rejects(importCharacter(n, { character, envelope: envelope(), now, ids, decisions: null, nearMatchKeys: [def.ddbKey] }), (e) => e.message.includes("Divine Smite") && e.message.includes(def.ddbKey));
  assert.equal(n.writes().length, 0);
  await assert.rejects(importCharacter(n, { character, envelope: envelope(), now, ids, decisions: { link: {}, separate: [] }, nearMatchKeys: [def.ddbKey] }), /Divine Smite/);
  assert.equal(n.writes().length, 0);
  const ok = await importCharacter(n, { character, envelope: envelope(), now, ids, decisions: { separate: [{ ddbKey: def.ddbKey, otherKey: "x" }] }, nearMatchKeys: [def.ddbKey] });
  assert.ok(ok.created.spells > 0);
});

test("decisions.link points the definition at the named row and records the key as an alias", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const smite = rowByName(n, ids.dataSources.spells, "Divine Smite");
  const key = textOf(smite, "DDB Key");
  await n.pages.update({ page_id: smite.id, properties: { "DDB Key": rt("spells|old") } });
  const before = rowsIn(n, "ds-spells").length;
  const r = await importCharacter(n, { character, envelope: envelope(), now, ids, decisions: { link: { [key]: smite.id } }, nearMatchKeys: [key] });
  assert.equal(rowsIn(n, "ds-spells").length, before);
  assert.equal(r.created.spells, 0);
  assert.ok(textOf(n.pagesById.get(smite.id), "DDB Aliases").split(/\s+/).includes(key));
  assert.ok(n.pagesById.get("char-toki").properties.Spells.relation.some((x) => x.id === smite.id));
});

test("a link naming a page that is not a row of that database refuses before any write", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const smite = rowByName(n, ids.dataSources.spells, "Divine Smite");
  const key = textOf(smite, "DDB Key");
  const start = n.writes().length;
  await assert.rejects(importCharacter(n, { character, envelope: envelope(), now, ids, decisions: { link: { [key]: "no-such-page" } }, nearMatchKeys: [key] }), (e) => e.message.includes(key) && e.message.includes("no-such-page"));
  const feat = rowsIn(n, "ds-feats")[0]; // a real page, but in the wrong database
  await assert.rejects(importCharacter(n, { character, envelope: envelope(), now, ids, decisions: { link: { [key]: feat.id } } }), /Divine Smite/);
  assert.equal(n.writes().length, start);
});

test("a link id pasted without dashes still links", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const smite = rowByName(n, ids.dataSources.spells, "Divine Smite");
  const key = textOf(smite, "DDB Key");
  await n.pages.update({ page_id: smite.id, properties: { "DDB Key": rt("spells|old") } });
  const before = rowsIn(n, "ds-spells").length;
  await importCharacter(n, { character, envelope: envelope(), now, ids, decisions: { link: { [key]: smite.id.replace(/-/g, "").toUpperCase() } }, nearMatchKeys: [key] });
  assert.equal(rowsIn(n, "ds-spells").length, before);
  assert.ok(textOf(n.pagesById.get(smite.id), "DDB Aliases").split(/\s+/).includes(key));
});

test("two definitions linked to one row both end up in its DDB Aliases, keeping existing ones", async () => {
  const n = setup();
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  const [a, b, c] = parseExport(envelope()).definitions.spells.map((d) => d.ddbKey);
  const rowA = rowsIn(n, "ds-spells").find((p) => textOf(p, "DDB Key") === a);
  await n.pages.update({ page_id: rowA.id, properties: { "DDB Key": rt(""), "DDB Aliases": rt("spells|prior") } });
  await importCharacter(n, { character, envelope: envelope(), now, ids, decisions: { link: { [a]: rowA.id, [b]: rowA.id, [c]: rowA.id } }, nearMatchKeys: [a, b, c] });
  const aliases = textOf(n.pagesById.get(rowA.id), "DDB Aliases").split(/\s+/).sort();
  assert.deepEqual(aliases, ["spells|prior", a, b, c].sort());
});
