import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCharacter } from "../../src/sync/new-character.mjs";
import { readJson } from "../../src/notion/pages.mjs";
import { fakeNotion } from "./fake-notion.mjs";

function setup() {
  const n = fakeNotion();
  n.seedPage("char-1", { data_source_id: "ds-characters" }, { Name: { title: [{ text: { content: "Dyp Schitt" } }] } });
  return { n, dir: mkdtempSync(join(tmpdir(), "chars-")) };
}

test("writes the config with the six fields and creates Live State and Saved Plays pages", async () => {
  const { n, dir } = setup();
  const r = await createCharacter(n, { slug: "dyp", characterPageId: "char-1", dir });
  const file = join(dir, "dyp.json");
  assert.equal(r.file, file);
  const c = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(Object.keys(c), ["slug", "name", "title", "mode", "modules", "notion"]);
  assert.equal(c.slug, "dyp");
  assert.equal(c.name, "Dyp Schitt");
  assert.equal(c.title, "Dyp Schitt Sheet");
  assert.equal(c.mode, "live");
  assert.deepEqual(c.modules, []);
  assert.deepEqual(Object.keys(c.notion), ["character", "state", "plays"]);
  assert.equal(c.notion.character, "char-1");

  const kids = (await n.blocks.children.list({ block_id: "char-1" })).results.filter((b) => b.type === "child_page");
  assert.deepEqual(kids.map((b) => b.child_page.title).sort(), ["Live State", "Saved Plays"]);
  assert.equal(kids.find((b) => b.child_page.title === "Live State").id, c.notion.state);
  assert.equal(kids.find((b) => b.child_page.title === "Saved Plays").id, c.notion.plays);
  assert.deepEqual(await readJson(n, c.notion.plays), { schema: "sheet-plays/1", plays: [] });
  assert.deepEqual(await readJson(n, c.notion.state), { schema: "sheet-state/1" });
});

test("refuses when the config exists, before touching Notion", async () => {
  const { n, dir } = setup();
  writeFileSync(join(dir, "dyp.json"), "{}");
  await assert.rejects(() => createCharacter(n, { slug: "dyp", characterPageId: "char-1", dir }), /already exists/);
  assert.equal(n.writes().length, 0);
  assert.equal(readFileSync(join(dir, "dyp.json"), "utf8"), "{}");
});

test("reuses existing Live State and Saved Plays pages instead of creating duplicates", async () => {
  const { n, dir } = setup();
  await createCharacter(n, { slug: "a", characterPageId: "char-1", dir });
  const before = n.writes().length;
  const r = await createCharacter(n, { slug: "b", characterPageId: "char-1", dir });
  assert.equal(n.writes().length, before, "no new Notion pages");
  assert.ok(existsSync(r.file));
});

test("refuses a bad slug and an unknown Characters row", async () => {
  const { n, dir } = setup();
  await assert.rejects(() => createCharacter(n, { slug: "../x", characterPageId: "char-1", dir }), /slug/);
  await assert.rejects(() => createCharacter(n, { slug: "ok", characterPageId: "nope", dir }), /nope/);
});
