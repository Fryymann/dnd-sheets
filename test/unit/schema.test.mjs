import { test } from "node:test";
import assert from "node:assert/strict";
import { planSetup, GAME_DATA_DBS, COMMON_PROPS, CHARACTER_PROPS, ITEMS_ARTIFACTS_PROPS, TIMINGS, INTENTS } from "../../src/notion/schema.mjs";

const nothing = { gameDataPageId: null, dbs: {}, characters: { properties: {} }, itemsArtifacts: { properties: {} } };

// What "everything exists" looks like: every expected property present with the expected type.
function everything() {
  const dbs = {};
  for (const db of GAME_DATA_DBS) {
    const properties = {};
    for (const [name, def] of Object.entries({ ...COMMON_PROPS, ...db.properties })) properties[name] = def.type;
    dbs[db.key] = { dataSourceId: "ds-" + db.key, properties };
  }
  const typeMap = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.type]));
  return { gameDataPageId: "gd", dbs, characters: { properties: typeMap(CHARACTER_PROPS) }, itemsArtifacts: { properties: typeMap(ITEMS_ARTIFACTS_PROPS) } };
}

test("eight game-data databases with the spec's titles", () => {
  assert.deepEqual(GAME_DATA_DBS.map((d) => d.key), ["spells", "items", "classes", "subclasses", "features", "species", "feats", "backgrounds"]);
  assert.deepEqual(GAME_DATA_DBS.map((d) => d.title), ["Spells", "Rules Items", "Classes", "Subclasses", "Features", "Species", "Feats", "Backgrounds"]);
});

test("common properties carry the timing and intent vocabularies", () => {
  assert.deepEqual(TIMINGS, ["Attack", "Action", "Bonus Action", "Reaction", "Rider", "Movement", "Free", "Passive", "Other"]);
  assert.deepEqual(INTENTS, ["Damage", "Control", "Buff", "Debuff", "Protect", "Heal", "Move", "Reveal", "Utility"]);
  assert.deepEqual(COMMON_PROPS["Default Timing"].select.options.map((o) => o.name), TIMINGS);
  assert.deepEqual(COMMON_PROPS["Default Intent"].multi_select.options.map((o) => o.name), INTENTS);
  for (const n of ["Name", "DDB Key", "Legacy", "Homebrew", "Reviewed", "Source", "Imported"]) assert.ok(COMMON_PROPS[n], n);
});

test("nothing exists: create the page, eight databases, then relations and character properties", () => {
  const a = planSetup(nothing);
  assert.equal(a[0].kind, "createPage");
  assert.equal(a.filter((x) => x.kind === "createDb").length, 8);
  const adds = a.filter((x) => x.kind === "addProperty");
  assert.ok(adds.some((x) => x.target === "characters" && x.name === "Spells"));
  assert.ok(adds.some((x) => x.target === "characters" && x.name === "Sheet Mode"));
  assert.ok(adds.some((x) => x.target === "itemsArtifacts" && x.name === "Rules Item"));
  assert.ok(adds.some((x) => x.target === "subclasses" && x.name === "Class"));
  // relations come after every database exists
  const lastCreate = a.map((x) => x.kind).lastIndexOf("createDb");
  assert.ok(a.findIndex((x) => x.kind === "addProperty") > lastCreate);
});

test("everything exists: nothing to do", () => {
  assert.deepEqual(planSetup(everything()), []);
});

test("a database missing one property: exactly one addProperty", () => {
  const e = everything();
  delete e.dbs.spells.properties.Ritual;
  assert.deepEqual(planSetup(e).map((x) => [x.kind, x.target, x.name]), [["addProperty", "spells", "Ritual"]]);
});

test("a same-named property of another type is a conflict, never a change", () => {
  const e = everything();
  e.characters.properties.Spells = "rich_text";
  const a = planSetup(e);
  assert.deepEqual(a.map((x) => [x.kind, x.target, x.name]), [["conflict", "characters", "Spells"]]);
  assert.equal(a[0].expected, "relation");
  assert.equal(a[0].actual, "rich_text");
});

test("alias, sync decision, sheet support and locked feature properties are additions", () => {
  const e = everything();
  for (const db of GAME_DATA_DBS) { delete e.dbs[db.key].properties["DDB Aliases"]; delete e.dbs[db.key].properties["Sync Decisions"]; }
  delete e.dbs.features.properties["Sheet Support"];
  delete e.dbs.feats.properties["Sheet Support"];
  delete e.characters.properties["Locked Features"];
  const adds = planSetup(e);
  assert.ok(adds.every((x) => x.kind === "addProperty"));
  assert.equal(adds.filter((x) => x.name === "DDB Aliases").length, 8);
  assert.equal(adds.filter((x) => x.name === "Sync Decisions").length, 8);
  assert.deepEqual(adds.filter((x) => x.name === "Sheet Support").map((x) => x.target).sort(), ["feats", "features"]);
  const sup = adds.find((x) => x.name === "Sheet Support").def;
  assert.deepEqual(sup.select.options.map((o) => o.name), ["Unreviewed", "Nothing needed", "Resource", "Per-turn pool", "Module candidate", "Module built"]);
  const lf = adds.find((x) => x.name === "Locked Features");
  assert.equal(lf.target, "characters");
  assert.deepEqual([lf.def.type, lf.def.to, lf.def.dual], ["relation", "features", true]);
});

test("extra properties Notion adds (back-relations) are ignored", () => {
  const e = everything();
  e.dbs.spells.properties["D&D Characters"] = "relation";
  assert.deepEqual(planSetup(e), []);
});
