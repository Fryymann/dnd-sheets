import { test } from "node:test";
import assert from "node:assert/strict";
import { identifyCharacter, ddbIdFromUrl } from "../../src/sync/identify.mjs";

const DYP_URL = "https://www.dndbeyond.com/characters/140036878";

function envelope(characterId, name) {
  return { exportedAt: "2026-11-08T00:00:00Z", source: "ddb", characterId, character: { name } };
}

test("ddbIdFromUrl reads the character ID with or without a trailing path or slash", () => {
  assert.equal(ddbIdFromUrl(DYP_URL), 140036878);
  assert.equal(ddbIdFromUrl(DYP_URL + "/"), 140036878);
  assert.equal(ddbIdFromUrl(DYP_URL + "/builder"), 140036878);
  assert.equal(ddbIdFromUrl("https://dndbeyond.com/characters/42?x=1"), 42);
});

test("ddbIdFromUrl returns null for anything that is not a character URL", () => {
  assert.equal(ddbIdFromUrl(null), null);
  assert.equal(ddbIdFromUrl(""), null);
  assert.equal(ddbIdFromUrl("https://www.dndbeyond.com/monsters/123"), null);
  assert.equal(ddbIdFromUrl("https://www.dndbeyond.com/characters/abc"), null);
});

test("identifyCharacter matches by DDB ID even when the row name is a short form", () => {
  const rows = [
    { pageId: "p-other", name: "Ilra", ddbUrl: "https://www.dndbeyond.com/characters/1" },
    { pageId: "p-dyp", name: "Dyp", ddbUrl: DYP_URL },
  ];
  const result = identifyCharacter(envelope(140036878, "Dyp Schitt"), rows);
  assert.equal(result.match, "id");
  assert.equal(result.pageId, "p-dyp");
  assert.equal(result.name, "Dyp");
});

test("identifyCharacter falls back to a name match when no row has the DDB ID", () => {
  const rows = [
    { pageId: "p-dyp", name: "Dyp", ddbUrl: null },
    { pageId: "p-ilra", name: "Ilra", ddbUrl: null },
  ];
  const result = identifyCharacter(envelope(140036878, "Dyp Schitt"), rows);
  assert.equal(result.match, "name");
  assert.equal(result.pageId, null);
  assert.deepEqual(result.candidates, [{ pageId: "p-dyp", name: "Dyp" }]);
});

test("identifyCharacter returns none when neither the ID nor a name matches", () => {
  const rows = [{ pageId: "p-ilra", name: "Ilra", ddbUrl: null }];
  const result = identifyCharacter(envelope(140036878, "Dyp Schitt"), rows);
  assert.equal(result.match, "none");
  assert.equal(result.pageId, null);
  assert.deepEqual(result.candidates, []);
});

test("identifyCharacter ignores a name candidate already linked to another DDB character", () => {
  const rows = [
    { pageId: "p-other", name: "Dyp", ddbUrl: "https://www.dndbeyond.com/characters/999" },
  ];
  const result = identifyCharacter(envelope(140036878, "Dyp Schitt"), rows);
  assert.equal(result.match, "none");
  assert.deepEqual(result.candidates, []);
});

test("identifyCharacter throws when two rows share the export's DDB character", () => {
  const rows = [
    { pageId: "p-1", name: "Dyp", ddbUrl: DYP_URL },
    { pageId: "p-2", name: "Dyp Schitt", ddbUrl: DYP_URL + "/" },
  ];
  assert.throws(
    () => identifyCharacter(envelope(140036878, "Dyp Schitt"), rows),
    (err) => /Dyp/.test(err.message) && /Dyp Schitt/.test(err.message) && /p-1/.test(err.message) && /p-2/.test(err.message),
  );
});
