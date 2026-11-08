import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeNotion, h2, code, para } from "./fake-notion.mjs";
import { rehashRows } from "../../scripts/rehash-rows.mjs";
import { hashOf } from "../../src/import/rows.mjs";
import { plainValue } from "../../src/import/rows.mjs";
import { createHash } from "node:crypto";

const ids = { dataSources: { feats: "ds-feats", spells: "ds-spells" } };
const oldHash = (raw) => createHash("sha1").update(JSON.stringify(raw)).digest("hex").slice(0, 16);
const t = (s) => [{ type: "text", text: { content: s } }];

function seedRow(n, id, ds, name, raw, hash, { block = true } = {}) {
  n.seedPage(id, { data_source_id: ds }, {
    Name: { title: t(name) }, "DDB Hash": { rich_text: t(hash) }, Imported: { date: { start: "2026-01-01" } }, Reviewed: { checkbox: true },
  });
  const blocks = [h2("Sheet defaults"), code("{\"timing\":\"Action\"}")];
  if (block === "bad") blocks.push(h2("DDB definition"), code("{not json"));
  else if (block) blocks.push(h2("DDB definition"), code(JSON.stringify(raw, null, 1)));
  else blocks.push(para("nothing"));
  n.seed(id, blocks);
}

const raw = { name: "War Caster", prerequisites: [{ a: 1 }], x: 2 };

test("an old-style hash is rewritten; nothing else is touched; a second run writes nothing", async () => {
  const n = fakeNotion();
  seedRow(n, "r1", "ds-feats", "War Caster", raw, oldHash(raw));
  seedRow(n, "r2", "ds-spells", "Same", { name: "Same" }, hashOf({ name: "Same" }));
  const before = structuredClone(n.pagesById.get("r1").properties);
  const first = await rehashRows(n, { ids });
  assert.equal(first.checked, 2);
  assert.equal(first.rewritten, 1);
  assert.deepEqual(first.skipped, []);
  const p = n.pagesById.get("r1").properties;
  assert.equal(plainValue(p["DDB Hash"]), hashOf(raw));
  assert.deepEqual(p.Imported, before.Imported);
  assert.deepEqual(p.Reviewed, before.Reviewed);
  const writes = n.writes();
  assert.equal(writes.length, 1);
  assert.deepEqual(Object.keys(writes[0].args.properties), ["DDB Hash"]);
  const second = await rehashRows(n, { ids });
  assert.equal(second.rewritten, 0);
  assert.equal(n.writes().length, 1);
});

test("dry run counts but writes nothing", async () => {
  const n = fakeNotion();
  seedRow(n, "r1", "ds-feats", "War Caster", raw, oldHash(raw));
  const r = await rehashRows(n, { ids, dryRun: true });
  assert.equal(r.rewritten, 1);
  assert.equal(n.writes().length, 0);
});

test("rows with a missing or unparseable definition are skipped and listed, not written", async () => {
  const n = fakeNotion();
  seedRow(n, "r1", "ds-feats", "No Block", raw, "old", { block: false });
  seedRow(n, "r2", "ds-feats", "Bad Block", raw, "old", { block: "bad" });
  seedRow(n, "r3", "ds-spells", "Fine", raw, "old");
  const r = await rehashRows(n, { ids });
  assert.equal(r.checked, 3);
  assert.equal(r.rewritten, 1);
  assert.deepEqual(r.skipped.map((s) => [s.pageId, s.name]), [["r1", "No Block"], ["r2", "Bad Block"]]);
  assert.ok(r.skipped.every((s) => s.reason));
  assert.equal(n.writes().length, 1);
  assert.equal(r.byDb.feats.skipped, 2);
  assert.equal(r.byDb.spells.rewritten, 1);
});
