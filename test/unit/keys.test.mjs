import { test } from "node:test";
import assert from "node:assert/strict";
import { slug, entryKey } from "../../src/compile/keys.mjs";

test("entry keys match the prototype format", () => {
  assert.equal(entryKey("act", "Paladin's Smite (Divine Smite)"), "act:paladin-s-smite-divine-smite");
  assert.equal(entryKey("spell", "Protection from Evil and Good"), "spell:protection-from-evil-and-good");
  assert.equal(slug("  Scroll: Guiding Bolt (6th) "), "scroll-guiding-bolt-6th");
});
