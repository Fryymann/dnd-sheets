import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPlan, rowsFromPages, formatPlan } from "../../src/sync/plan.mjs";
import { parseExport } from "../../src/ddb/parse-export.mjs";
import { hashOf } from "../../src/import/rows.mjs";
import { entryKey } from "../../src/compile/keys.mjs";

const envelopeOf = (name) => JSON.parse(readFileSync(`tests/fixtures/ddb/${name}.json`, "utf8"));
const DYP = "dyp-2026-11-08";
const DBS = ["classes", "species", "feats", "subclasses", "features", "backgrounds", "spells", "items"];
const emptyRows = () => Object.fromEntries(DBS.map((db) => [db, []]));
const emptyCustom = () => ({ overrides: {}, extraEntries: [], fixes: [], modules: {}, notes: {} });
const identity = { match: "id", pageId: "char-dyp", name: "Dyp", candidates: [] };

// A Notion row as the planner sees it, for one parsed definition.
function rowOf(db, def, extra = {}) {
  const p = def.props || {};
  return {
    pageId: `page-${def.ddbKey}`, keys: [def.ddbKey], name: def.name, legacy: def.legacy, hash: hashOf(def.raw),
    classKey: p.classKey || null, subclassKey: p.subclassKey || null, speciesKey: p.speciesKey || null,
    level: db === "features" ? p.level ?? null : null, sheetSupport: "Nothing needed", syncDecisions: [],
    defaultTiming: null, defaultIntent: [], ...extra,
  };
}
const rowsFromParse = (parsed) => Object.fromEntries(DBS.map((db) => [db, parsed.definitions[db].map((d) => rowOf(db, d))]));
const allDefs = (parsed) => DBS.flatMap((db) => parsed.definitions[db].map((d) => ({ db, d })));
const keys = (list) => list.map((x) => x.key || x.ddbKey).sort();

test("new character: every definition without a row is created, everything is added, created features and feats are review candidates", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const rowsByDb = emptyRows();
  const tough = parsed.definitions.feats.find((f) => f.name === "Tough");
  const warCaster = parsed.definitions.feats.find((f) => f.name === "War Caster");
  rowsByDb.feats.push(rowOf("feats", tough, { sheetSupport: "Unreviewed" }), rowOf("feats", warCaster, { sheetSupport: "Resource" }));

  const plan = buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null });
  assert.equal(plan.schema, "sync-plan/1");
  assert.deepEqual(plan.export, { exportedAt: envelope.exportedAt, characterId: 140036878, name: "Dyp Schitt" });
  assert.equal(plan.identity, identity);

  const expectCreate = allDefs(parsed).filter(({ d }) => d !== tough && d !== warCaster);
  assert.equal(plan.rows.create.length, expectCreate.length);
  assert.deepEqual(plan.rows.create.map((c) => `${c.db}/${c.ddbKey}`).sort(), expectCreate.map(({ db, d }) => `${db}/${d.ddbKey}`).sort());
  assert.deepEqual(plan.rows.create.find((c) => c.ddbKey === parsed.definitions.spells[0].ddbKey), { db: "spells", ddbKey: parsed.definitions.spells[0].ddbKey, name: parsed.definitions.spells[0].name });
  assert.deepEqual(plan.rows.nearMatch, []);
  assert.deepEqual(plan.rows.changed, []);

  const ddb = parsed.ddb;
  assert.deepEqual(keys(plan.summary.added.features), keys(ddb.features));
  assert.deepEqual(keys(plan.summary.added.lockedFeatures), keys(ddb.lockedFeatures));
  assert.deepEqual(keys(plan.summary.added.feats), keys(ddb.feats));
  assert.deepEqual(keys(plan.summary.added.spells), keys(ddb.spells));
  assert.deepEqual(keys(plan.summary.added.items), [...new Set(ddb.items.map((i) => i.key))].sort());
  assert.deepEqual(plan.summary.added.creatures, []);
  for (const list of Object.values(plan.summary.removed)) assert.deepEqual(list, []);
  assert.ok(plan.summary.added.spells.every((s) => s.name && s.source), "added spells carry name and source");
  assert.ok(plan.summary.added.features.every((f) => f.name && typeof f.level === "number"));
  assert.equal(plan.summary.identity.before, null);
  assert.deepEqual(plan.summary.identity.after, { level: 18, classLine: ddb.identity.classLine, species: "Elf", background: ddb.identity.background });
  assert.ok(plan.summary.numbers.some((n) => n.field === "hp.max" && n.before === null && n.after === ddb.hp.max));
  assert.ok(plan.summary.numbers.some((n) => n.field === "pact" && n.after.level === 4));

  const locked = new Set(ddb.lockedFeatures.map((l) => l.key));
  const expectReview = [...parsed.definitions.features.map((d) => `features/${d.ddbKey}`),
    ...parsed.definitions.feats.filter((d) => d !== warCaster).map((d) => `feats/${d.ddbKey}`)].sort();
  assert.deepEqual(plan.review.map((r) => `${r.db}/${r.ddbKey}`).sort(), expectReview);
  assert.ok(plan.review.find((r) => r.ddbKey === tough.ddbKey), "existing Unreviewed row is a review candidate");
  for (const r of plan.review) assert.equal(r.locked, locked.has(r.ddbKey), r.name);
  assert.ok(plan.review.some((r) => r.locked));
});

test("re-run with nothing changed gives an empty plan (Review Focus 1)", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const build = { schema: "character-build/1", ddb: parseExport(envelopeOf(DYP)).ddb, custom: emptyCustom() };
  const plan = buildPlan({ envelope, parsed, build, rowsByDb: rowsFromParse(parsed), identity, decisions: null });
  assert.deepEqual(plan.rows, { create: [], nearMatch: [], changed: [] });
  assert.deepEqual(plan.conflicts, []);
  for (const [k, list] of Object.entries(plan.summary.added)) assert.deepEqual(list, [], `added.${k}`);
  for (const [k, list] of Object.entries(plan.summary.removed)) assert.deepEqual(list, [], `removed.${k}`);
  assert.deepEqual(plan.summary.numbers, []);
  assert.deepEqual(plan.summary.identity.before, plan.summary.identity.after);
  assert.deepEqual(plan.review, []);
});

test("near-matches are scoped to the same parent for features, database-wide for feats", () => {
  const envelope = envelopeOf("bjorn-2026-11-08");
  const parsed = parseExport(envelope);
  const rowsByDb = emptyRows();
  // Artificer Spellcasting (from Bob): same name as Bjorn's Wizard Spellcasting, different class.
  rowsByDb.features.push({ ...rowOf("features", { ddbKey: "class-feature:12497127", name: "Spellcasting", legacy: false, raw: {}, props: { classKey: "789467139:2656866", level: 1 } }) });
  // Bjorn's Wizard Spellcasting under a different key: same class and level, so a near-match.
  const wizSpell = parsed.definitions.features.find((f) => f.name === "Spellcasting");
  const plan = buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null });
  assert.ok(plan.rows.create.some((c) => c.ddbKey === wizSpell.ddbKey), "Wizard Spellcasting is a clear create");
  assert.deepEqual(plan.rows.nearMatch, []);

  rowsByDb.features.push(rowOf("features", { ...wizSpell, ddbKey: "class-feature:old-wizard-spellcasting" }));
  const plan2 = buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null });
  const nm = plan2.rows.nearMatch.find((n) => n.ddbKey === wizSpell.ddbKey);
  assert.ok(nm, "same class and level is a near-match");
  assert.equal(nm.candidate.ddbKey, "class-feature:old-wizard-spellcasting");
  assert.ok(!plan2.rows.create.some((c) => c.ddbKey === wizSpell.ddbKey), "a near-match is not also a create");
});

test("a feat with a new key near-matches an existing feat of the same name; legacy difference has no recommendation", () => {
  const envelope = envelopeOf("bob-2026-11-08");
  const parsed = parseExport(envelope);
  const alert = parsed.definitions.feats.find((f) => f.name === "Alert");
  const tokiAlert = { pageId: "page-toki-alert", keys: ["1088085227:12"], name: "Alert", legacy: false, hash: "abc", classKey: null, subclassKey: null, speciesKey: null, level: null, sheetSupport: null, syncDecisions: [] };

  const rowsByDb = emptyRows();
  rowsByDb.feats.push(tokiAlert);
  const plan = buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null });
  assert.deepEqual(plan.rows.nearMatch.filter((n) => n.ddbKey === alert.ddbKey), [{
    db: "feats", ddbKey: alert.ddbKey, name: "Alert", hash: hashOf(alert.raw), legacy: false,
    candidate: { pageId: "page-toki-alert", ddbKey: "1088085227:12", name: "Alert", legacy: false }, recommend: "link",
  }]);
  assert.ok(!plan.rows.create.some((c) => c.ddbKey === alert.ddbKey));
  assert.ok(!plan.rows.changed.some((c) => c.ddbKey === alert.ddbKey), "a near-match with a different hash is not also a changed row");
  assert.deepEqual(plan.collisions, []);

  rowsByDb.feats[0] = { ...tokiAlert, legacy: true };
  const legacyPlan = buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null });
  assert.equal(legacyPlan.rows.nearMatch.find((n) => n.ddbKey === alert.ddbKey).recommend, null);

  // Two existing Alert rows: one collision entry; the near-match prefers the candidate with the same legacy flag.
  rowsByDb.feats = [{ ...tokiAlert, legacy: true }, { ...tokiAlert, pageId: "page-other-alert", keys: ["1088085227:999"] }];
  const two = buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null });
  assert.deepEqual(two.collisions, [{ db: "feats", name: "Alert", rows: [{ pageId: "page-toki-alert", ddbKey: "1088085227:12" }, { pageId: "page-other-alert", ddbKey: "1088085227:999" }] }]);
  const nm = two.rows.nearMatch.find((n) => n.ddbKey === alert.ddbKey);
  assert.equal(nm.candidate.pageId, "page-other-alert");
  assert.equal(nm.recommend, "link");
});

test("recorded link and separate decisions suppress the near-match question", () => {
  const envelope = envelopeOf("bob-2026-11-08");
  const parsed = parseExport(envelope);
  const alert = parsed.definitions.feats.find((f) => f.name === "Alert");
  const rowsByDb = emptyRows();
  rowsByDb.feats.push({ pageId: "page-toki-alert", keys: ["1088085227:12"], name: "Alert", legacy: false, hash: hashOf(alert.raw), classKey: null, subclassKey: null, speciesKey: null, level: null, sheetSupport: "Nothing needed", syncDecisions: [] });

  const linked = buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: { schema: "sync-decisions/1", link: { [alert.ddbKey]: "page-toki-alert" } } });
  assert.ok(!linked.rows.nearMatch.some((n) => n.ddbKey === alert.ddbKey));
  assert.ok(!linked.rows.create.some((c) => c.ddbKey === alert.ddbKey));

  const separate = buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: { separate: [{ ddbKey: alert.ddbKey, otherKey: "1088085227:12" }] } });
  assert.ok(!separate.rows.nearMatch.some((n) => n.ddbKey === alert.ddbKey));
  assert.ok(separate.rows.create.some((c) => c.ddbKey === alert.ddbKey));

  rowsByDb.feats[0].syncDecisions = [{ kind: "separate", otherKey: alert.ddbKey, at: "2026-11-08" }];
  const onRow = buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null });
  assert.ok(!onRow.rows.nearMatch.some((n) => n.ddbKey === alert.ddbKey));
  assert.ok(onRow.rows.create.some((c) => c.ddbKey === alert.ddbKey));
});

test("Dyp's Rogue and Warlock Ability Score Improvement stay two creates, and neither near-matches the other class's row", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const rogueAsi = parsed.definitions.features.find((f) => f.ddbKey === "class-feature:10292331");
  const warlockAsi = parsed.definitions.features.find((f) => f.ddbKey === "class-feature:10292368");
  assert.equal(rogueAsi.name, warlockAsi.name);
  const plan = buildPlan({ envelope, parsed, build: null, rowsByDb: emptyRows(), identity, decisions: null });
  const created = plan.rows.create.filter((c) => c.db === "features" && c.name === "Ability Score Improvement").map((c) => c.ddbKey).sort();
  assert.deepEqual(created, [rogueAsi.ddbKey, warlockAsi.ddbKey].sort());

  // Two Rogue ASI rows already in Notion under other keys (levels 4 and 8): the class has more than one row of that
  // name, so the level must match too. The Warlock definitions never match a Rogue row.
  const rogueAt = (level) => parsed.definitions.features.find((f) => f.props.classKey === rogueAsi.props.classKey && f.props.level === level && /ability score improvement/i.test(f.name));
  const rowsByDb = emptyRows();
  rowsByDb.features.push(rowOf("features", { ...rogueAsi, ddbKey: "class-feature:old-rogue-asi-4" }));
  rowsByDb.features.push(rowOf("features", { ...rogueAt(8), ddbKey: "class-feature:old-rogue-asi-8" }));
  const plan2 = buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null });
  assert.deepEqual(plan2.rows.nearMatch.map((n) => [n.ddbKey, n.candidate.ddbKey]).sort(),
    [[rogueAsi.ddbKey, "class-feature:old-rogue-asi-4"], [rogueAt(8).ddbKey, "class-feature:old-rogue-asi-8"]].sort());
  assert.ok(plan2.rows.create.some((c) => c.ddbKey === warlockAsi.ddbKey));
  assert.ok(plan2.rows.create.some((c) => c.ddbKey === rogueAt(10).ddbKey), "the 10th-level Rogue ASI has no same-level row");
  assert.deepEqual(plan2.collisions, [], "two rows of one name at different levels are not a collision");
});

test("a feature whose parent has one row of that name near-matches it at any level (a re-release that moved it)", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const boon = parsed.definitions.features.find((f) => f.name === "Epic Boon" && f.props.classKey === parsed.definitions.features.find((x) => x.ddbKey === "class-feature:10292331").props.classKey);
  const rowsByDb = emptyRows();
  rowsByDb.features.push(rowOf("features", { ...boon, ddbKey: "class-feature:old-epic-boon", props: { ...boon.props, level: 20 } }));
  const plan = buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null });
  assert.deepEqual(plan.rows.nearMatch.filter((n) => n.name === "Epic Boon").map((n) => [n.ddbKey, n.candidate.ddbKey]), [[boon.ddbKey, "class-feature:old-epic-boon"]]);
});

test("existing same-name rows recorded as kept separate are not listed as collisions", () => {
  const envelope = envelopeOf("bob-2026-11-08");
  const parsed = parseExport(envelope);
  const row = (pageId, key, extra = {}) => ({ pageId, keys: [key], name: "Alert", legacy: false, hash: "abc", classKey: null, subclassKey: null, speciesKey: null, level: null, sheetSupport: null, syncDecisions: [], ...extra });
  const rowsByDb = emptyRows();
  rowsByDb.feats = [row("page-a", "1088085227:12", { syncDecisions: [{ kind: "separate", otherKey: "1088085227:999", at: "2026-11-08" }] }), row("page-b", "1088085227:999")];
  assert.deepEqual(buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null }).collisions, []);
  // Recorded on the other row, the other way round: the same.
  rowsByDb.feats = [row("page-a", "1088085227:12"), row("page-b", "1088085227:999", { syncDecisions: [{ kind: "separate", otherKey: "1088085227:12", at: "2026-11-08" }] })];
  assert.deepEqual(buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null }).collisions, []);
  // A third Alert row not separated from the others keeps the group, without the separated pair's own entry.
  rowsByDb.feats.push(row("page-c", "1088085227:777"));
  assert.deepEqual(buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null }).collisions.map((c) => c.rows.map((r) => r.pageId)), [["page-a", "page-b", "page-c"]]);
});

test("a changed definition that differs only in identity fields is marked identityOnly", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const tough = parsed.definitions.feats.find((f) => f.name === "Tough");
  const make = (raw) => {
    const rowsByDb = rowsFromParse(parsed);
    const i = rowsByDb.feats.findIndex((r) => r.keys[0] === tough.ddbKey);
    rowsByDb.feats[i] = { ...rowsByDb.feats[i], hash: "0000000000000000", raw };
    return rowsByDb;
  };
  const build = { ddb: parsed.ddb, custom: emptyCustom() };
  const ids = { id: 1, definitionKey: "x:1", slug: "old-tough", sources: [], moreDetailsUrl: "/old", entityTypeId: 2 };
  const only = buildPlan({ envelope, parsed, build, rowsByDb: make({ ...tough.raw, ...ids }), identity, decisions: null }).rows.changed;
  assert.deepEqual(only.map((c) => [c.ddbKey, c.fields, c.identityOnly]), [[tough.ddbKey, [], true]]);
  const plan = buildPlan({ envelope, parsed, build, rowsByDb: make({ ...tough.raw, ...ids, description: "Old." }), identity, decisions: null });
  assert.deepEqual(plan.rows.changed.map((c) => [c.fields, "identityOnly" in c]), [[["description"], false]]);
  assert.match(formatPlan(buildPlan({ envelope, parsed, build, rowsByDb: make({ ...tough.raw, ...ids }), identity, decisions: null })), /Tough.*rules text unchanged/);
});

test("the plan counts the character's rows still Unreviewed, and says so in one line", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const build = { ddb: parseExport(envelopeOf(DYP)).ddb, custom: emptyCustom() };
  const rowsByDb = rowsFromParse(parsed);
  const tough = rowsByDb.feats.find((r) => r.name === "Tough");
  const speedy = rowsByDb.feats.find((r) => r.name === "Speedy");
  tough.sheetSupport = "Unreviewed";
  speedy.sheetSupport = null;
  const plan = buildPlan({ envelope, parsed, build, rowsByDb, identity, decisions: null });
  assert.deepEqual(plan.review, [], "the character had both before, so they are not candidates");
  assert.equal(plan.unreviewed, 2);
  assert.match(formatPlan(plan), /^2 rows this character has are still Unreviewed$/m);
  const answered = buildPlan({ envelope, parsed, build, rowsByDb, identity, decisions: { review: { [tough.keys[0]]: "Resource" } } });
  assert.equal(answered.unreviewed, 1);
});

test("a changed definition lists the differing fields, unless its hash was already accepted or declined", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const tough = parsed.definitions.feats.find((f) => f.name === "Tough");
  const want = hashOf(tough.raw);
  const make = (extra) => {
    const rowsByDb = rowsFromParse(parsed);
    const i = rowsByDb.feats.findIndex((r) => r.keys[0] === tough.ddbKey);
    rowsByDb.feats[i] = { ...rowsByDb.feats[i], hash: "0000000000000000", raw: { ...tough.raw, description: "Old text.", prerequisites: ["varies"] }, ...extra };
    return rowsByDb;
  };
  const build = { ddb: parsed.ddb, custom: emptyCustom() };
  const plan = buildPlan({ envelope, parsed, build, rowsByDb: make({}), identity, decisions: null });
  assert.deepEqual(plan.rows.changed, [{ db: "feats", ddbKey: tough.ddbKey, name: "Tough", hash: want, pageId: `page-${tough.ddbKey}`, fields: ["description"] }]);

  for (const kind of ["declined", "accepted", "superseded"]) {
    const p = buildPlan({ envelope, parsed, build, rowsByDb: make({ syncDecisions: [{ kind, hash: want, at: "2026-11-08" }] }), identity, decisions: null });
    assert.deepEqual(p.rows.changed, [], kind);
  }
  const stale = buildPlan({ envelope, parsed, build, rowsByDb: make({ syncDecisions: [{ kind: "declined", hash: "someoldhash", at: "2026-11-01" }] }), identity, decisions: null });
  assert.equal(stale.rows.changed.length, 1, "a decision about another hash does not answer this one");
  const inFile = buildPlan({ envelope, parsed, build, rowsByDb: make({}), identity, decisions: { declineChanged: [{ ddbKey: tough.ddbKey, hash: want }] } });
  assert.deepEqual(inFile.rows.changed, []);

  // The same definition under an old-style stored hash: still listed (the importer will hold it back too), marked.
  const oldHash = buildPlan({ envelope, parsed, build, rowsByDb: make({ raw: { ...tough.raw, prerequisites: ["varies"] } }), identity, decisions: null });
  assert.deepEqual(oldHash.rows.changed, [{ db: "feats", ddbKey: tough.ddbKey, name: "Tough", hash: want, pageId: `page-${tough.ddbKey}`, fields: [], staleHash: true }]);
  assert.match(formatPlan(oldHash), /Tough.*stored hash/);

  // Without the row's stored definition, the field list falls back to what the properties show.
  const noRaw = buildPlan({ envelope, parsed, build, rowsByDb: make({ raw: undefined, name: "Tough (old)" }), identity, decisions: null });
  assert.deepEqual(noRaw.rows.changed[0].fields, ["name"]);
});

test("level-up across a lock moves exactly the unlocked features and creates no rows (Review Focus 3)", () => {
  const before = parseExport(envelopeOf(DYP));
  const envelope = envelopeOf(DYP);
  envelope.character.classes.find((k) => k.definition.name === "Rogue").level = 11;
  const parsed = parseExport(envelope);
  const plan = buildPlan({ envelope, parsed, build: { ddb: before.ddb, custom: emptyCustom() }, rowsByDb: rowsFromParse(before), identity, decisions: null });
  const unlocked = before.ddb.lockedFeatures.filter((l) => l.unlock === "Rogue 11").map((l) => l.key).sort();
  assert.ok(unlocked.length >= 1);
  assert.deepEqual(keys(plan.summary.added.features), unlocked);
  assert.deepEqual(keys(plan.summary.removed.lockedFeatures), unlocked);
  assert.deepEqual(plan.summary.added.lockedFeatures, []);
  assert.deepEqual(plan.summary.removed.features, []);
  assert.deepEqual(plan.rows.create, []);
  assert.deepEqual(plan.rows.changed, []);
  assert.equal(plan.summary.identity.before.level, 18);
  assert.equal(plan.summary.identity.after.level, 19);
  assert.ok(plan.summary.added.features.some((f) => f.name === "Improved Cunning Strike" && f.level === 11));
});

test("conflicts: orphaned override, stale fix, removed spell with an override; recorded answers suppress them", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const rowsByDb = rowsFromParse(parsed);
  const beforeDdb = structuredClone(parsed.ddb);
  beforeDdb.spells.push({ key: "spell-gone", source: "Warlock", prepared: false, alwaysPrepared: false });
  rowsByDb.spells.push({ pageId: "page-meteor-swarm", keys: ["spell-gone"], name: "Meteor Swarm", legacy: false, hash: "x", classKey: null, subclassKey: null, speciesKey: null, level: null, sheetSupport: null, syncDecisions: [] });
  const kept = parsed.definitions.spells[0];
  const custom = {
    ...emptyCustom(),
    overrides: { "act:not-a-thing": { note: "x" }, "spell:meteor-swarm": { note: "big" }, [entryKey("spell", kept.name)]: { note: "still here" } },
    fixes: [{ path: "hp.max", value: 1, ddbWas: parsed.ddb.hp.max - 5, why: "test" }, { path: "speed.walk", value: 40, ddbWas: parsed.ddb.speed.walk, why: "fresh" }],
  };
  const plan = buildPlan({ envelope, parsed, build: { ddb: beforeDdb, custom }, rowsByDb, identity, decisions: null });
  assert.deepEqual(plan.summary.removed.spells.map((s) => s.name), ["Meteor Swarm"]);
  assert.deepEqual(plan.conflicts.map((c) => `${c.code} ${c.key}`).sort(), ["orphan act:not-a-thing", "removed-with-custom spell:meteor-swarm", "stale-fix hp.max"]);
  assert.ok(plan.conflicts.every((c) => typeof c.message === "string" && c.message.length));
  assert.match(plan.conflicts.find((c) => c.code === "removed-with-custom").message, /Meteor Swarm/);

  const answered = buildPlan({ envelope, parsed, build: { ddb: beforeDdb, custom: { ...custom, syncDecisions: [{ kind: "conflict", key: "hp.max", answer: "keep", reason: "house rule", at: "2026-11-08" }] } },
    rowsByDb, identity, decisions: { character: [{ kind: "conflict", key: "act:not-a-thing", answer: "keep", reason: "module" }] } });
  assert.deepEqual(answered.conflicts.map((c) => c.key), ["spell:meteor-swarm"]);
});

test("saved-play steps that will not resolve are orphans", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const kept = parsed.definitions.spells[0];
  const plays = { schema: "sheet-plays/1", plays: [{ name: "Opener", steps: [{ k: entryKey("spell", kept.name) }, { k: "act:vanished" }, { k: "uni:dash" }] }] };
  const plan = buildPlan({ envelope, parsed, build: { ddb: parsed.ddb, custom: emptyCustom() }, rowsByDb: rowsFromParse(parsed), identity, decisions: null, plays });
  assert.deepEqual(plan.conflicts.map((c) => `${c.code} ${c.key}`), ["orphan act:vanished"]);
});

test("one key that is a row's DDB Key and another row's alias is a collision", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const rowsByDb = rowsFromParse(parsed);
  const tough = rowsByDb.feats.find((r) => r.name === "Tough");
  rowsByDb.feats.push({ ...tough, pageId: "page-other", keys: ["1088085227:other", tough.keys[0]], name: "Durable" });
  const plan = buildPlan({ envelope, parsed, build: { ddb: parsed.ddb, custom: emptyCustom() }, rowsByDb, identity, decisions: null });
  const c = plan.collisions.filter((x) => x.db === "feats");
  assert.deepEqual(c, [{ db: "feats", name: "Tough", key: tough.keys[0], rows: [{ pageId: tough.pageId, ddbKey: tough.keys[0] }, { pageId: "page-other", ddbKey: "1088085227:other" }] }]);
});

test("facts report class levels, ASI levels, slots, pact, legacy keys and counts", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const plan = buildPlan({ envelope, parsed, build: null, rowsByDb: emptyRows(), identity, decisions: null });
  assert.deepEqual(plan.facts.classLevels, [{ name: "Rogue", level: 10, subclass: "Soulknife" }, { name: "Warlock", level: 8, subclass: "Fiend Patron" }]);
  assert.deepEqual(plan.facts.asiLevels, [{ class: "Rogue", level: 4 }, { class: "Rogue", level: 8 }, { class: "Rogue", level: 10 }, { class: "Warlock", level: 4 }, { class: "Warlock", level: 8 }]);
  assert.deepEqual(plan.facts.slots, []);
  assert.deepEqual(plan.facts.pact, { count: 2, level: 4 });
  assert.ok(Array.isArray(plan.facts.legacyKeys));
  assert.equal(plan.facts.counts.spells, parsed.ddb.spells.length);
  assert.equal(plan.facts.counts.lockedFeatures, 22);
});

test("rowsFromPages reads Notion pages, treating missing sync properties as empty", () => {
  const rt = (s) => ({ rich_text: [{ plain_text: s }] });
  const pagesByDb = {
    classes: [{ id: "c-1", properties: { Name: { title: [{ plain_text: "Rogue" }] }, "DDB Key": rt("cls:rogue"), "DDB Hash": rt("h1"), Legacy: { checkbox: false } } }],
    features: [
      { id: "f-1", properties: { Name: { title: [{ plain_text: "Sneak Attack" }] }, "DDB Key": rt("cf:1"), "DDB Hash": rt("h2"), Legacy: { checkbox: false },
        Level: { number: 1 }, Class: { relation: [{ id: "c-1" }] }, Subclass: { relation: [] }, Species: { relation: [] } } },
      { id: "f-2", properties: { Name: { title: [{ plain_text: "Cunning Action" }] }, "DDB Key": rt("cf:2"), "DDB Hash": rt("h3"), Legacy: { checkbox: true },
        Level: { number: 2 }, Class: { relation: [{ id: "c1" }] }, "DDB Aliases": rt("cf:2b cf:2c"), "Sheet Support": { select: { name: "Unreviewed" } },
        "Sync Decisions": rt(JSON.stringify([{ kind: "declined", hash: "h9", at: "2026-11-08" }])), "Default Timing": { select: { name: "Bonus" } }, "Default Intent": { multi_select: [{ name: "Move" }] } } },
    ],
  };
  const r = rowsFromPages(pagesByDb);
  assert.deepEqual(r.features[0], { pageId: "f-1", keys: ["cf:1"], name: "Sneak Attack", legacy: false, hash: "h2", classKey: "cls:rogue", subclassKey: null, speciesKey: null, level: 1,
    sheetSupport: null, syncDecisions: [], defaultTiming: null, defaultIntent: [] });
  assert.deepEqual(r.features[1].keys, ["cf:2", "cf:2b", "cf:2c"]);
  assert.equal(r.features[1].classKey, "cls:rogue", "relation ids match with or without dashes");
  assert.equal(r.features[1].sheetSupport, "Unreviewed");
  assert.deepEqual(r.features[1].syncDecisions, [{ kind: "declined", hash: "h9", at: "2026-11-08" }]);
  assert.equal(r.features[1].defaultTiming, "Bonus");
  assert.deepEqual(r.features[1].defaultIntent, ["Move"]);
  assert.equal(r.classes[0].level, null);
  for (const db of DBS) assert.ok(Array.isArray(r[db]), db);
});

test("an unreadable Sync Decisions is marked by rowsFromPages and is a conflict when the export touches the row", () => {
  const rt = (s) => ({ rich_text: [{ plain_text: s }] });
  const page = (id, key, decisions) => ({ id, properties: { Name: { title: [{ plain_text: "Tough" }] }, "DDB Key": rt(key), "DDB Hash": rt("h"), "Sync Decisions": rt(decisions) } });
  const rows = rowsFromPages({ feats: [page("f-1", "k:1", "{not json"), page("f-2", "k:2", '{"kind":"accepted"}'), page("f-3", "k:3", " ")] });
  assert.deepEqual(rows.feats.map((r) => [r.syncDecisions, !!r.syncDecisionsUnreadable]), [[[], true], [[], true], [[], false]]);

  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const rowsByDb = rowsFromParse(parsed);
  const tough = rowsByDb.feats.find((r) => r.name === "Tough");
  tough.syncDecisionsUnreadable = true;
  rowsByDb.spells.push({ ...rowOf("spells", { ddbKey: "spells|unrelated", name: "Unrelated", legacy: false, raw: {}, props: {} }), syncDecisionsUnreadable: true });
  const build = { ddb: parsed.ddb, custom: emptyCustom() };
  const plan = buildPlan({ envelope, parsed, build, rowsByDb, identity, decisions: { character: [{ kind: "conflict", key: tough.keys[0], answer: "x", reason: "y" }] } });
  assert.deepEqual(plan.conflicts.map((c) => [c.code, c.key]), [["unreadable-sync-decisions", tough.keys[0]]], "only rows the export touches; an answer does not hide it");
  assert.match(plan.conflicts[0].message, /Tough.*not a JSON list/);
});

test("formatPlan prints the sections in the agreed order", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const rowsByDb = emptyRows();
  const text = formatPlan(buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null }));
  const order = ["Export", "Character", "Rows to create", "Near-matches", "Changed rows", "Conflicts", "Review candidates", "Existing collisions"];
  let at = -1;
  for (const h of order) {
    const i = text.indexOf(h);
    assert.ok(i > at, `${h} after the previous section`);
    at = i;
  }
  assert.match(text, /2026-11-08/);
  assert.match(text, /Dyp/);
});

test("a row that another definition of this export resolves to is not a near-match candidate", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const rowsByDb = rowsFromParse(parsed);
  const tough = parsed.definitions.feats.find((f) => f.name === "Tough");
  const twin = { ...tough, ddbKey: "1088085227:tough-phb", name: "Tough (PHB)", raw: { ...tough.raw, id: 1 } };
  const withTwin = { ...parsed, definitions: { ...parsed.definitions, feats: [...parsed.definitions.feats, twin] } };
  const plan = buildPlan({ envelope, parsed: withTwin, build: { ddb: parsed.ddb, custom: emptyCustom() }, rowsByDb, identity, decisions: null });
  assert.ok(!plan.rows.nearMatch.some((n) => n.ddbKey === twin.ddbKey), "Tough's row belongs to Tough");
  assert.deepEqual(plan.rows.create.filter((c) => c.db === "feats").map((c) => c.ddbKey), [twin.ddbKey]);

  // Without Tough in the export, its row is free and the twin near-matches it.
  const alone = { ...parsed, definitions: { ...parsed.definitions, feats: [...parsed.definitions.feats.filter((f) => f !== tough), twin] } };
  const plan2 = buildPlan({ envelope, parsed: alone, build: { ddb: parsed.ddb, custom: emptyCustom() }, rowsByDb, identity, decisions: null });
  assert.deepEqual(plan2.rows.nearMatch.map((n) => [n.ddbKey, n.candidate.pageId]), [[twin.ddbKey, `page-${tough.ddbKey}`]]);
});

test("a feature's parent is compared by the parent row, also when the export knows the parent by an alias or a link", () => {
  const envelope = envelopeOf("bjorn-2026-11-08");
  const parsed = parseExport(envelope);
  const wizSpell = parsed.definitions.features.find((f) => f.name === "Spellcasting");
  const wizardKey = wizSpell.props.classKey;
  const base = () => {
    const rowsByDb = emptyRows();
    rowsByDb.features.push(rowOf("features", { ...wizSpell, ddbKey: "class-feature:old-spellcasting", props: { ...wizSpell.props, classKey: "789467139:old-wizard" } }));
    return rowsByDb;
  };
  const wizardRow = (keys) => ({ ...rowOf("classes", parsed.definitions.classes[0]), pageId: "page-wizard", keys });

  const byAlias = base();
  byAlias.classes.push(wizardRow(["789467139:old-wizard", wizardKey]));
  const plan = buildPlan({ envelope, parsed, build: null, rowsByDb: byAlias, identity, decisions: null });
  assert.deepEqual(plan.rows.nearMatch.filter((n) => n.db === "features").map((n) => [n.ddbKey, n.candidate.ddbKey]), [[wizSpell.ddbKey, "class-feature:old-spellcasting"]]);
  assert.ok(!plan.rows.create.some((c) => c.ddbKey === wizSpell.ddbKey));

  const byLink = base();
  byLink.classes.push(wizardRow(["789467139:old-wizard"]));
  const linked = buildPlan({ envelope, parsed, build: null, rowsByDb: byLink, identity, decisions: { link: { [wizardKey]: "page-wizard" } } });
  assert.deepEqual(linked.rows.nearMatch.filter((n) => n.db === "features").map((n) => n.ddbKey), [wizSpell.ddbKey]);
});

test("review lists created rows and rows new to this character with no review status, not the character's old rows", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const unreviewed = () => Object.fromEntries(DBS.map((db) => [db, parsed.definitions[db].map((d) => rowOf(db, d, { sheetSupport: "Unreviewed" }))]));
  const build = { ddb: parseExport(envelopeOf(DYP)).ddb, custom: emptyCustom() };
  assert.deepEqual(buildPlan({ envelope, parsed, build, rowsByDb: unreviewed(), identity, decisions: null }).review, []);

  // Tough is new to this character: its existing row, Unreviewed, is a candidate; Speedy (Nothing needed) is not.
  const before = structuredClone(build.ddb);
  const tough = parsed.definitions.feats.find((f) => f.name === "Tough");
  const speedy = parsed.definitions.feats.find((f) => f.name === "Speedy");
  before.feats = before.feats.filter((f) => f.key !== tough.ddbKey && f.key !== speedy.ddbKey);
  const rowsByDb = unreviewed();
  rowsByDb.feats.find((r) => r.keys[0] === speedy.ddbKey).sheetSupport = "Nothing needed";
  const plan = buildPlan({ envelope, parsed, build: { ddb: before, custom: emptyCustom() }, rowsByDb, identity, decisions: null });
  assert.deepEqual(plan.review, [{ db: "feats", ddbKey: tough.ddbKey, name: "Tough", locked: false }]);
});

test("changed and near-match entries carry the export definition's stable hash", () => {
  const envelope = envelopeOf(DYP);
  const parsed = parseExport(envelope);
  const rowsByDb = rowsFromParse(parsed);
  const tough = parsed.definitions.feats.find((f) => f.name === "Tough");
  const i = rowsByDb.feats.findIndex((r) => r.keys[0] === tough.ddbKey);
  rowsByDb.feats[i] = { ...rowsByDb.feats[i], hash: "0000000000000000" };
  const plan = buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null });
  const c = plan.rows.changed.find((x) => x.ddbKey === tough.ddbKey);
  assert.equal(c.hash, hashOf(tough.raw));

  const rows2 = rowsFromParse(parsed);
  const j = rows2.feats.findIndex((r) => r.keys[0] === tough.ddbKey);
  rows2.feats[j] = { ...rows2.feats[j], keys: ["other:key"] };
  const plan2 = buildPlan({ envelope, parsed, build: null, rowsByDb: rows2, identity, decisions: null });
  const n = plan2.rows.nearMatch.find((x) => x.ddbKey === tough.ddbKey);
  assert.ok(n, "Tough is a near-match when its row has another key");
  assert.equal(n.hash, hashOf(tough.raw));
});

test("several same-name rows with the same legacy flag: no recommendation, and every candidate is listed", () => {
  const envelope = envelopeOf("bob-2026-11-08");
  const parsed = parseExport(envelope);
  const alert = parsed.definitions.feats.find((f) => f.name === "Alert");
  const row = (pageId, key) => ({ pageId, keys: [key], name: "Alert", legacy: false, hash: "abc", classKey: null, subclassKey: null, speciesKey: null, level: null, sheetSupport: null, syncDecisions: [] });
  const rowsByDb = emptyRows();
  rowsByDb.feats = [row("page-a", "1088085227:12"), row("page-b", "1088085227:999")];
  const plan = buildPlan({ envelope, parsed, build: null, rowsByDb, identity, decisions: null });
  const nm = plan.rows.nearMatch.find((n) => n.ddbKey === alert.ddbKey);
  assert.equal(nm.recommend, null);
  assert.deepEqual(nm.others, [{ pageId: "page-b", ddbKey: "1088085227:999", name: "Alert", legacy: false }]);
  assert.match(formatPlan(plan), /Alert .*~ existing Alert \(1088085227:12\) or Alert \(1088085227:999\); recommend nothing \(several rows share this name: compare their text\)/);
});
