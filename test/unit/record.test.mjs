import { test } from "node:test";
import assert from "node:assert/strict";
import { recordDecisions, linkHashes, loadDecisions, priorHashes } from "../../src/sync/record.mjs";
import { readJson, writeJson } from "../../src/notion/pages.mjs";
import { fakeNotion } from "./fake-notion.mjs";

const now = new Date("2026-11-08T10:00:00Z");
const AT = now.toISOString();
const rt = (s) => ({ rich_text: [{ type: "text", text: { content: s } }] });
const textOf = (n, id, prop) => (n.pagesById.get(id).properties[prop]?.rich_text || []).map((t) => t.plain_text).join("");
const listOf = (n, id) => { const t = textOf(n, id, "Sync Decisions"); return t ? JSON.parse(t) : []; };

const CUSTOM = { overrides: { "feat:tough": { note: "x" } }, extraEntries: [{ a: 1 }], fixes: [], modules: { m: { z: 1 } }, notes: { k: "v" } };

async function setup() {
  const n = fakeNotion();
  n.seedPage("row-a", { data_source_id: "ds-features" }, { Name: { title: [{ text: { content: "A" } }] }, "Sync Decisions": rt(JSON.stringify([{ kind: "accepted", hash: "old", at: "2026-01-01T00:00:00.000Z" }])) });
  n.seedPage("row-b", { data_source_id: "ds-features" }, { Name: { title: [{ text: { content: "B" } }] } });
  n.seedPage("row-c", { data_source_id: "ds-feats" }, { Name: { title: [{ text: { content: "C" } }] }, "Sheet Support": { select: { name: "Unreviewed" } } });
  await writeJson(n, "build-1", { schema: "character-build/1", ddb: { characterId: 1 }, custom: structuredClone(CUSTOM) });
  return n;
}
const rowPageIds = { "k:a": "row-a", "k:b": "row-b", "k:c": "row-c" };

test("appends accepted, declined and separate to the right rows without rewriting existing entries", async () => {
  const n = await setup();
  const decisions = {
    acceptChanged: [{ ddbKey: "k:a", hash: "h1" }],
    declineChanged: [{ ddbKey: "k:b", hash: "h2" }],
    separate: [{ ddbKey: "k:new", otherKey: "k:a" }],
  };
  await recordDecisions(n, { buildId: "build-1", rowPageIds, decisions, now });
  assert.deepEqual(listOf(n, "row-a"), [
    { kind: "accepted", hash: "old", at: "2026-01-01T00:00:00.000Z" },
    { kind: "accepted", hash: "h1", at: AT },
    { kind: "separate", otherKey: "k:new", at: AT },
  ]);
  assert.deepEqual(listOf(n, "row-b"), [{ kind: "declined", hash: "h2", at: AT }]);
});

test("a second identical call writes nothing", async () => {
  const n = await setup();
  const decisions = {
    acceptChanged: [{ ddbKey: "k:a", hash: "h1" }], declineChanged: [{ ddbKey: "k:b", hash: "h2" }],
    separate: [{ ddbKey: "k:new", otherKey: "k:a" }],
    character: [{ kind: "conflict", key: "hp", answer: "ddb", reason: "levelled" }],
    review: { "k:c": "Resource" },
  };
  await recordDecisions(n, { buildId: "build-1", rowPageIds, decisions, now });
  const start = n.writes().length;
  const later = new Date("2026-11-09T00:00:00Z");
  const r = await recordDecisions(n, { buildId: "build-1", rowPageIds, decisions, now: later });
  assert.equal(n.writes().length, start);
  assert.equal(r.rows + r.character + r.reviewed, 0);
});

test("character decisions append to custom.syncDecisions and leave every other custom field untouched", async () => {
  const n = await setup();
  const before = await readJson(n, "build-1");
  const item = { kind: "ddb-mismatch", key: "abilities.STR", answer: "keep", reason: "belt of giant strength" };
  await recordDecisions(n, { buildId: "build-1", rowPageIds, decisions: { character: [item] }, now });
  const after = await readJson(n, "build-1");
  assert.deepEqual(after.custom.syncDecisions, [{ ...item, at: AT }]);
  const { syncDecisions, ...rest } = after.custom;
  assert.equal(JSON.stringify(rest), JSON.stringify(before.custom));
  assert.equal(JSON.stringify(after.ddb), JSON.stringify(before.ddb));
  // a second, different answer appends after the first
  await recordDecisions(n, { buildId: "build-1", rowPageIds, decisions: { character: [item, { kind: "conflict", key: "x", answer: "a", reason: "r" }] }, now });
  assert.equal((await readJson(n, "build-1")).custom.syncDecisions.length, 2);
});

test("no character decisions: the Build page is never written", async () => {
  const n = await setup();
  const start = n.writes().length;
  await recordDecisions(n, { buildId: "build-1", rowPageIds, decisions: { acceptChanged: [{ ddbKey: "k:b", hash: "h" }] }, now });
  assert.ok(!n.writes().slice(start).some((c) => c.name === "blocks.update" || c.name === "blocks.children.append"));
  assert.ok(n.writes().length > start);
});

test("review sets Sheet Support; an unknown value or key is refused before anything is written", async () => {
  const n = await setup();
  await recordDecisions(n, { buildId: "build-1", rowPageIds, decisions: { review: { "k:c": "Module candidate" } }, now });
  assert.equal(n.pagesById.get("row-c").properties["Sheet Support"].select.name, "Module candidate");
  const start = n.writes().length;
  await assert.rejects(() => recordDecisions(n, { buildId: "build-1", rowPageIds, decisions: { acceptChanged: [{ ddbKey: "k:b", hash: "h" }], review: { "k:c": "Bogus" } }, now }), /Sheet Support/);
  await assert.rejects(() => recordDecisions(n, { buildId: "build-1", rowPageIds, decisions: { acceptChanged: [{ ddbKey: "k:b", hash: "h" }], review: { "k:nope": "Resource" } }, now }), /k:nope/);
  assert.equal(n.writes().length, start);
});

test("a linked definition whose row hash differs is recorded as declined unless acceptChanged names it", async () => {
  const n = await setup();
  const hashes = { "k:a": { export: "E1", row: "R1" }, "k:b": { export: "E2", row: "R2" }, "k:c": { export: "same", row: "same" } };
  const decisions = { link: { "k:a": "row-a", "k:b": "row-b", "k:c": "row-c" }, acceptChanged: [{ ddbKey: "k:b", hash: "E2" }] };
  await recordDecisions(n, { buildId: "build-1", rowPageIds, decisions, linkHashes: hashes, now });
  assert.deepEqual(listOf(n, "row-a").slice(1), [{ kind: "declined", hash: "E1", at: AT }]);
  assert.deepEqual(listOf(n, "row-b"), [{ kind: "accepted", hash: "E2", at: AT }]);
  assert.deepEqual(listOf(n, "row-c"), []);
});

test("an accepted change also records the row's earlier hash as superseded", async () => {
  const n = await setup();
  await recordDecisions(n, { buildId: "build-1", rowPageIds, decisions: { acceptChanged: [{ ddbKey: "k:b", hash: "new" }] }, priorHashes: { "k:b": "before" }, now });
  assert.deepEqual(listOf(n, "row-b"), [{ kind: "accepted", hash: "new", at: AT }, { kind: "superseded", hash: "before", at: AT }]);
});

test("priorHashes gives each accepted key's row hash before the import, by key or by link", () => {
  const rowsByDb = { feats: [{ pageId: "row-a", keys: ["k:a"], hash: "ha" }, { pageId: "row-b", keys: ["k:b"], hash: "hb" }, { pageId: "row-c", keys: ["k:c"], hash: "same" }] };
  const decisions = { link: { "k:new": "rowb" }, acceptChanged: [{ ddbKey: "k:a", hash: "x" }, { ddbKey: "k:new", hash: "y" }, { ddbKey: "k:c", hash: "same" }] };
  assert.deepEqual(priorHashes({ rowsByDb, decisions }), { "k:a": "ha", "k:new": "hb" });
});

test("the Build is written with the importer's ddb, never a stale read of it", async () => {
  const n = await setup();
  const ddb = { characterId: 1, exportedAt: "2026-11-08T00:00:00Z" };
  await recordDecisions(n, { buildId: "build-1", rowPageIds, decisions: { character: [{ kind: "conflict", key: "x", answer: "a", reason: "r" }] }, ddb, now });
  const after = await readJson(n, "build-1");
  assert.deepEqual(after.ddb, ddb);
  assert.equal(after.custom.syncDecisions.length, 1);
});

test("linkHashes compares each linked definition's hash with its row's", () => {
  const parsed = { definitions: { features: [{ ddbKey: "k:a", raw: { id: 1 } }, { ddbKey: "k:b", raw: { id: 2 } }] } };
  const rowsByDb = { features: [{ pageId: "row-a", hash: "nope" }, { pageId: "row-b", hash: null }] };
  const h = linkHashes({ parsed, rowsByDb, decisions: { link: { "k:a": "row-a" } } });
  assert.deepEqual(Object.keys(h), ["k:a"]);
  assert.equal(h["k:a"].row, "nope");
  assert.match(h["k:a"].export, /^[0-9a-f]{8,}$/);
});

test("dryRun reads but writes nothing, and reports what it would write", async () => {
  const n = await setup();
  const start = n.writes().length;
  const r = await recordDecisions(n, { buildId: "build-1", rowPageIds, decisions: { declineChanged: [{ ddbKey: "k:b", hash: "h2" }], character: [{ kind: "conflict", key: "x", answer: "a", reason: "r" }], review: { "k:c": "Resource" } }, now, dryRun: true });
  assert.equal(n.writes().length, start);
  assert.equal(r.rows, 1);
  assert.equal(r.character, 1);
  assert.equal(r.reviewed, 1);
});

test("loadDecisions checks the schema and the slug", () => {
  assert.throws(() => loadDecisions({ schema: "nope" }, "toki"), /sync-decisions\/1/);
  assert.throws(() => loadDecisions({ schema: "sync-decisions/1", slug: "bob" }, "toki"), /bob/);
  assert.equal(loadDecisions({ schema: "sync-decisions/1", slug: "toki" }, "toki").slug, "toki");
  assert.equal(loadDecisions({ schema: "sync-decisions/1" }, null).schema, "sync-decisions/1");
});

test("an object or array answer recorded twice appends once, whatever the key order", async () => {
  const n = await setup();
  const a1 = { kind: "conflict", key: "hp", answer: { keep: "ddb", detail: [1, { x: 1, y: 2 }] }, reason: "r" };
  const a2 = { kind: "conflict", key: "hp", answer: { detail: [1, { y: 2, x: 1 }], keep: "ddb" }, reason: "r" };
  await recordDecisions(n, { buildId: "build-1", rowPageIds, decisions: { character: [a1] }, now });
  const start = n.writes().length;
  const r = await recordDecisions(n, { buildId: "build-1", rowPageIds, decisions: { character: [a1, a2] }, now });
  assert.equal(r.character, 0);
  assert.equal(n.writes().length, start);
  assert.equal((await readJson(n, "build-1")).custom.syncDecisions.length, 1);
});

test("a Sync Decisions value that is not a JSON list stops everything before any write, naming the row", async () => {
  const n = await setup();
  n.seedPage("row-bad", { data_source_id: "ds-features" }, { Name: { title: [{ text: { content: "Odd Row" } }] }, "Sync Decisions": rt("{not json") });
  n.seedPage("row-obj", { data_source_id: "ds-features" }, { Name: { title: [{ text: { content: "Obj Row" } }] }, "Sync Decisions": rt('{"kind":"accepted"}') });
  for (const id of ["row-bad", "row-obj"]) {
    const start = n.writes().length;
    await assert.rejects(() => recordDecisions(n, { buildId: "build-1", rowPageIds: { ...rowPageIds, "k:bad": id }, decisions: { acceptChanged: [{ ddbKey: "k:b", hash: "h" }, { ddbKey: "k:bad", hash: "h" }] }, now }),
      (e) => e.message.includes(id === "row-bad" ? "Odd Row" : "Obj Row") && e.message.includes(id) && e.message.includes("ds-features"));
    assert.equal(n.writes().length, start);
  }
  assert.equal(textOf(n, "row-bad", "Sync Decisions"), "{not json");
});
