import { test } from "node:test";
import assert from "node:assert/strict";
import { normName } from "../../src/sync/names.mjs";

test("normName drops a trailing parenthesised source tag", () => {
  assert.equal(normName("Order of Scribes (TCoE)"), "order of scribes");
});

test("normName drops a trailing dash tag", () => {
  assert.equal(normName("Guild Artisan - Baldur’s Gate"), "guild artisan");
});

test("normName collapses punctuation and spacing differences", () => {
  assert.equal(normName("Mage  Slayer"), "mage slayer");
  assert.equal(normName("mage-slayer"), "mage slayer");
});

test("normName keeps plain names apart from case", () => {
  assert.equal(normName("Ability Score Improvement"), "ability score improvement");
});

test("normName drops a leading number prefix", () => {
  assert.equal(normName("8: Ability Score Improvement"), "ability score improvement");
});

test("normName treats curly and straight apostrophes as equal", () => {
  assert.equal(normName("Paladin’s Smite"), normName("Paladin's Smite"));
});

test("normName removes apostrophes rather than splitting on them", () => {
  assert.equal(normName("Hunter's Mark"), "hunters mark");
  assert.equal(normName("Hunter’s Mark"), "hunters mark");
  assert.equal(normName("Hunters Mark"), "hunters mark");
});
