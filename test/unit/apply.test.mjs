import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applySync } from "../../src/sync/apply.mjs";
import { loadPlan } from "../../src/sync/load.mjs";
import { formatImportReport } from "../../src/import/report.mjs";
import { importCharacter } from "../../src/import/import.mjs";
import { parseExport } from "../../src/ddb/parse-export.mjs";
import { hashOf } from "../../src/import/rows.mjs";
import { fakeNotion } from "./fake-notion.mjs";

const ids = {
  characters: "ds-characters",
  dataSources: { spells: "ds-spells", items: "ds-items", classes: "ds-classes", subclasses: "ds-subclasses", features: "ds-features", species: "ds-species", feats: "ds-feats", backgrounds: "ds-backgrounds" },
};
const envelope = () => JSON.parse(readFileSync("tests/fixtures/ddb/toki-2026-08-13.json", "utf8"));
const character = { slug: "toki", notion: { character: "char-toki" } };
const now = new Date("2026-11-08T12:00:00Z");
const textOf = (p, name) => (p.properties[name]?.rich_text || []).map((t) => t.plain_text ?? t.text.content).join("");
const smiteChanged = () => {
  const env = envelope();
  for (const g of [env.character.classSpells[0].spells, ...Object.values(env.character.spells)]) {
    for (const s of g || []) if (s.definition.name === "Divine Smite") s.definition.description = "<p>changed again</p>";
  }
  return env;
};
const smiteRow = (n) => [...n.pagesById.values()].find((p) => p.parent.data_source_id === "ds-spells" && p.properties.Name.title.map((t) => t.plain_text).join("") === "Divine Smite");

async function imported({ withUrl = true } = {}) {
  const n = fakeNotion();
  n.seedPage("char-toki", { data_source_id: "ds-characters" }, {
    Name: { title: [{ text: { content: "Toki Ironlung" } }] },
    ...(withUrl ? { "DnD Beyond": { url: `https://www.dndbeyond.com/characters/${envelope().characterId}` } } : {}),
  });
  await importCharacter(n, { character, envelope: envelope(), now, ids });
  return n;
}
const apply = (n, over = {}) => applySync(n, { slug: "toki", config: character, envelope: envelope(), ids, now, ...over, decisions: over.decisions ? { schema: "sync-decisions/1", slug: "toki", ...over.decisions } : null });

// An export that WOULD write if the import ran: Smite changed, with the change accepted.
const writing = () => {
  const def = parseExport(smiteChanged()).definitions.spells.find((d) => d.name === "Divine Smite");
  return { envelope: smiteChanged(), decisions: { acceptChanged: [{ ddbKey: def.ddbKey, hash: hashOf(def.raw) }] } };
};

test("refuses when the export is not matched to a Characters row by DDB ID, before any write", async () => {
  const n = await imported({ withUrl: false });
  const start = n.writes().length;
  await assert.rejects(() => apply(n, writing()), /new-character/);
  assert.equal(n.writes().length, start);
});

test("refuses when the matched row is not the config's character, before any write", async () => {
  const n = await imported();
  const start = n.writes().length;
  await assert.rejects(() => apply(n, { ...writing(), config: { ...character, notion: { character: "other" } } }), /other|char-toki/);
  assert.equal(n.writes().length, start);
});

test("a decisions file naming unknown keys is refused before any write, listing every bad entry (dry run too)", async () => {
  const n = await imported();
  const w = writing();
  const bad = { ...w.decisions, link: { "nope|1": "x" }, separate: [{ ddbKey: "nope|2", otherKey: "nope|3" }], declineChanged: [{ ddbKey: "nope|4", hash: "h" }],
    review: { [w.decisions.acceptChanged[0].ddbKey]: "Resource" }, character: [{ kind: "bogus", key: "k", answer: 1, reason: "r" }] };
  for (const dryRun of [false, true]) {
    const start = n.writes().length;
    await assert.rejects(() => apply(n, { envelope: w.envelope, decisions: bad, dryRun }), (e) => ["link: nope|1", "separate: nope|2", "separate (otherKey): nope|3", "declineChanged: nope|4", "review (must be a Feature or Feat)", "character kind: bogus"].every((s) => e.message.includes(s)));
    assert.equal(n.writes().length, start);
  }
});

test("accepted change: import updates the row, then the decision is recorded with its hash", async () => {
  const n = await imported();
  const def = parseExport(smiteChanged()).definitions.spells.find((d) => d.name === "Divine Smite");
  const oldHash = textOf(smiteRow(n), "DDB Hash");
  const r = await apply(n, { envelope: smiteChanged(), decisions: { acceptChanged: [{ ddbKey: def.ddbKey, hash: hashOf(def.raw) }] } });
  assert.equal(r.report.updated.spells, 1);
  assert.deepEqual(JSON.parse(textOf(smiteRow(n), "Sync Decisions")).map(({ at, ...x }) => x), [{ kind: "accepted", hash: hashOf(def.raw) }, { kind: "superseded", hash: oldHash }]);
  assert.equal(r.recorded.rows, 1);
});

test("declined change: the row is held back and the declined hash is recorded so a re-plan does not ask again", async () => {
  const n = await imported();
  const def = parseExport(smiteChanged()).definitions.spells.find((d) => d.name === "Divine Smite");
  const oldHash = textOf(smiteRow(n), "DDB Hash");
  const r = await apply(n, { envelope: smiteChanged(), decisions: { declineChanged: [{ ddbKey: def.ddbKey, hash: hashOf(def.raw) }] } });
  assert.equal(textOf(smiteRow(n), "DDB Hash"), oldHash);
  assert.equal(r.report.pendingChanged.length, 1);
  assert.equal(JSON.parse(textOf(smiteRow(n), "Sync Decisions"))[0].kind, "declined");
  // a fresh plan with no decisions file now has nothing to ask about that row
  const again = await apply(n, { envelope: smiteChanged(), dryRun: true });
  assert.equal(again.plan.rows.changed.length, 0);
});

test("a failed import records nothing", async () => {
  const n = await imported();
  const def = parseExport(smiteChanged()).definitions.spells.find((d) => d.name === "Divine Smite");
  await assert.rejects(() => apply(n, { envelope: smiteChanged(), decisions: { link: { [def.ddbKey]: "no-such-page" }, declineChanged: [{ ddbKey: def.ddbKey, hash: hashOf(def.raw) }] } }));
  assert.equal(textOf(smiteRow(n), "Sync Decisions"), "");
});

test("dry run writes nothing at all and says what it would record", async () => {
  const n = await imported();
  const def = parseExport(smiteChanged()).definitions.spells.find((d) => d.name === "Divine Smite");
  const start = n.writes().length;
  const r = await apply(n, { envelope: smiteChanged(), dryRun: true, decisions: { declineChanged: [{ ddbKey: def.ddbKey, hash: hashOf(def.raw) }] } });
  assert.equal(n.writes().length, start);
  assert.equal(r.recorded.dryRun, true);
  assert.equal(r.recorded.rows, 1);
});

test("cycle: Dyp links Toki's Weapon Mastery and accepts its change; then neither character's plan asks again (spec 5.3)", async () => {
  const n = await imported();
  const dypEnvelope = () => JSON.parse(readFileSync("tests/fixtures/ddb/dyp-2026-11-08.json", "utf8"));
  const dyp = { slug: "dyp", notion: { character: "char-dyp" } };
  n.seedPage("char-dyp", { data_source_id: "ds-characters" }, {
    Name: { title: [{ text: { content: "Dyp Schitt" } }] }, "DnD Beyond": { url: `https://www.dndbeyond.com/characters/${dypEnvelope().characterId}` },
  });
  const planOf = async (env, config, decisions = null) => (await loadPlan(n, { ids, envelope: env, decisions, findConfig: () => config })).plan;

  const first = await planOf(dypEnvelope(), dyp);
  const wm = first.rows.nearMatch.find((x) => x.db === "feats" && x.name === "Weapon Mastery");
  assert.ok(wm, "Dyp's Weapon Mastery near-matches Toki's");
  const decisions = { schema: "sync-decisions/1", slug: "dyp", link: { [wm.ddbKey]: wm.candidate.pageId },
    separate: first.rows.nearMatch.filter((x) => x !== wm).map((x) => ({ ddbKey: x.ddbKey, otherKey: x.candidate.ddbKey })) };
  const second = await planOf(dypEnvelope(), dyp, decisions);
  const changed = second.rows.changed.find((c) => c.ddbKey === wm.ddbKey);
  assert.ok(changed, "the link shows the definition change");
  decisions.acceptChanged = [{ ddbKey: wm.ddbKey, hash: changed.hash }];
  decisions.declineChanged = second.rows.changed.filter((c) => c !== changed).map((c) => ({ ddbKey: c.ddbKey, hash: c.hash }));
  const done = await applySync(n, { slug: "dyp", config: dyp, envelope: dypEnvelope(), ids, decisions, now });
  assert.deepEqual(done.decided.links.map((x) => [x.name, x.pageId]), [["Weapon Mastery", wm.candidate.pageId]]);
  assert.deepEqual(done.decided.superseded.map((x) => x.ddbKey), [wm.ddbKey]);
  const text = formatImportReport({ slug: "dyp", file: "dyp.json", envelope: dypEnvelope(), r: done.report, now, plan: done.plan, decisions, decided: done.decided, recorded: done.recorded, characterName: "Dyp Schitt" });
  assert.match(text, /Weapon Mastery \(`[^`]+`\) -> "Weapon Mastery"/);
  assert.match(text, /superseded: Weapon Mastery/);

  for (const [env, config] of [[envelope(), character], [dypEnvelope(), dyp]]) {
    const plan = await planOf(env, config);
    assert.deepEqual(plan.rows, { create: [], nearMatch: [], changed: [] }, config.slug);
    assert.deepEqual(plan.conflicts, [], config.slug);
  }
});

test("a decisions file touching a row whose Sync Decisions is unreadable is refused before the import", async () => {
  const n = await imported();
  await n.pages.update({ page_id: smiteRow(n).id, properties: { "Sync Decisions": { rich_text: [{ type: "text", text: { content: "{oops" } }] } } });
  const start = n.writes().length;
  await assert.rejects(() => apply(n, writing()), (e) => e.message.includes("Divine Smite") && e.message.includes(smiteRow(n).id) && /not a JSON list/.test(e.message));
  assert.equal(n.writes().length, start);
});

test("a link for a key that already belongs to another row is refused, naming both rows", async () => {
  const n = await imported();
  const smite = smiteRow(n);
  const other = [...n.pagesById.values()].find((p) => p.parent.data_source_id === "ds-spells" && p.id !== smite.id);
  const key = textOf(smite, "DDB Key");
  const start = n.writes().length;
  await assert.rejects(() => apply(n, { decisions: { link: { [key]: other.id } } }),
    (e) => e.message.includes(key) && e.message.includes(smite.id) && e.message.includes(other.id) && e.message.includes("Divine Smite"));
  assert.equal(n.writes().length, start);
  // A link to the row the key already resolves to is harmless.
  await apply(n, { decisions: { link: { [key]: smite.id } }, dryRun: true });
});

test("refuses before any write when Notion lacks the sync properties, pointing at setup-notion", async () => {
  for (const [ds, drop] of [["ds-features", "Sheet Support"], ["ds-spells", "DDB Aliases"], ["ds-items", "Sync Decisions"], ["ds-characters", "Locked Features"]]) {
    const n = await imported();
    n.dropProperty(ds, drop);
    const start = n.writes().length;
    await assert.rejects(() => apply(n, writing()), (e) => e.message.includes("setup-notion.mjs") && e.message.includes(drop), `${ds} ${drop}`);
    assert.equal(n.writes().length, start);
  }
});

test("unresolved near matches are handed to the importer, which refuses them", async () => {
  const n = await imported();
  // Rename the stored row's key so the export's Divine Smite no longer resolves by key: a same-name near match.
  const row = smiteRow(n);
  const key = textOf(row, "DDB Key");
  await n.pages.update({ page_id: row.id, properties: { "DDB Key": { rich_text: [{ type: "text", text: { content: "spells|other" } }] } } });
  const start = n.writes().length;
  await assert.rejects(() => apply(n, {}), (e) => e.message.includes("Divine Smite") && e.message.includes(key));
  assert.equal(n.writes().length, start);
});
