import { test } from "node:test";
import assert from "node:assert/strict";
import { readJson, writeJson, toRichTextChunks, MAX_JSON_CHARS, PageTooLargeError } from "../../src/notion/pages.mjs";
import { fakeNotion, h2, code, para } from "./fake-notion.mjs";

test("a 150,000-character JSON value round-trips through writeJson and readJson", async () => {
  const n = fakeNotion();
  const value = { texts: Array.from({ length: 1500 }, (_, i) => "x".repeat(90) + i) };
  assert.ok(JSON.stringify(value, null, 1).length > 140000);
  await writeJson(n, "page1", value);
  assert.deepEqual(await readJson(n, "page1"), value);
});

test("chunks are at most 2,000 characters and never split a surrogate pair", () => {
  const s = "a".repeat(1999) + "😀" + "b".repeat(3000);
  const chunks = toRichTextChunks(s);
  assert.ok(chunks.every((c) => c.text.content.length <= 2000));
  assert.equal(chunks.map((c) => c.text.content).join(""), s);
  assert.equal(chunks[0].text.content.length, 1999);
});

test("writing under a heading leaves the other heading's block untouched", async () => {
  const n = fakeNotion();
  n.seed("row", [h2("Sheet defaults"), code("{}"), h2("DDB definition"), code('{"id":1}')]);
  await writeJson(n, "row", { grantsAdv: true }, { heading: "Sheet defaults" });
  assert.deepEqual(await readJson(n, "row", { heading: "Sheet defaults" }), { grantsAdv: true });
  assert.deepEqual(await readJson(n, "row", { heading: "DDB definition" }), { id: 1 });
});

test("writing under a missing heading appends the heading and its block", async () => {
  const n = fakeNotion();
  n.seed("row", [h2("Sheet defaults"), code("{}")]);
  await writeJson(n, "row", { id: 2 }, { heading: "DDB definition" });
  assert.deepEqual(await readJson(n, "row", { heading: "DDB definition" }), { id: 2 });
  assert.deepEqual(await readJson(n, "row", { heading: "Sheet defaults" }), {});
});

test("a new page gets the intro line before the JSON block", async () => {
  const n = fakeNotion();
  await writeJson(n, "p", { a: 1 }, { intro: "Written by the compiler. Don't edit." });
  const { results } = await n.blocks.children.list({ block_id: "p" });
  assert.deepEqual(results.map((b) => b.type), ["paragraph", "code"]);
});

test("updating an existing block keeps a single code block on the page", async () => {
  const n = fakeNotion();
  n.seed("p", [para("intro"), code('{"v":1}')]);
  await writeJson(n, "p", { v: 2 });
  const { results } = await n.blocks.children.list({ block_id: "p" });
  assert.equal(results.filter((b) => b.type === "code").length, 1);
  assert.deepEqual(await readJson(n, "p"), { v: 2 });
});

test("reading a page with two code blocks and no heading throws, naming the page", async () => {
  const n = fakeNotion();
  n.seed("twin", [code("{}"), code("{}")]);
  await assert.rejects(readJson(n, "twin"), /twin/);
});

test("reading a page with no JSON block throws, naming the page", async () => {
  const n = fakeNotion();
  n.seed("empty", [para("nothing")]);
  await assert.rejects(readJson(n, "empty"), /empty/);
});

test("JSON over the size cap throws PageTooLargeError before any write", async () => {
  const n = fakeNotion();
  const big = { s: "y".repeat(MAX_JSON_CHARS) };
  await assert.rejects(writeJson(n, "p", big), (e) => e instanceof PageTooLargeError && e.chars > MAX_JSON_CHARS);
  assert.equal(n.writes().length, 0);
});

test("a page with more than 100 blocks is read across pages of results", async () => {
  const n = fakeNotion();
  n.seed("long", [...Array.from({ length: 120 }, (_, i) => para("p" + i)), code('{"found":true}')]);
  assert.deepEqual(await readJson(n, "long"), { found: true });
});
