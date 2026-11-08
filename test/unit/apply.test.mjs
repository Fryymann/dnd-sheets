import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applySync } from "../../src/sync/apply.mjs";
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
  const r = await apply(n, { envelope: smiteChanged(), decisions: { acceptChanged: [{ ddbKey: def.ddbKey, hash: hashOf(def.raw) }] } });
  assert.equal(r.report.updated.spells, 1);
  assert.deepEqual(JSON.parse(textOf(smiteRow(n), "Sync Decisions")).map(({ at, ...x }) => x), [{ kind: "accepted", hash: hashOf(def.raw) }]);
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
