import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatImportReport, writeImportReport } from "../../src/import/report.mjs";
import { describeDecisions } from "../../src/sync/record.mjs";

const envelope = { exportedAt: "2026-11-08T09:00:00Z" };
const now = new Date("2026-11-08T12:00:00Z");
const r = { created: { feats: 1 }, updated: { feats: 1 }, unchanged: { feats: 3 }, pendingChanged: [{ db: "spells", name: "Divine Smite", ddbKey: "sp:1" }], orphans: [], checks: [], buildPageId: "build-1" };

test("describeDecisions names every answer: links, separate pairs, accepted, declined (also by link), superseded, character and review", () => {
  const parsed = { definitions: { feats: [{ ddbKey: "f:wm-dyp", name: "Weapon Mastery" }, { ddbKey: "f:tough", name: "Tough" }, { ddbKey: "f:alert-new", name: "Alert" }], features: [{ ddbKey: "cf:cs", name: "Cunning Strike" }, { ddbKey: "cf:sa", name: "Sneak Attack" }] } };
  const rowsByDb = { feats: [{ pageId: "page-wm", keys: ["f:wm-toki"], name: "Weapon Mastery (Toki)", hash: "old" }, { pageId: "page-alert", keys: ["f:alert-old"], name: "Alert", hash: "a" }, { pageId: "page-tough", keys: ["f:tough"], name: "Tough", hash: "t" }] };
  const decisions = {
    link: { "f:wm-dyp": "page-wm", "f:tough-2": "page-tough" }, separate: [{ ddbKey: "f:alert-new", otherKey: "f:alert-old" }],
    acceptChanged: [{ ddbKey: "f:wm-dyp", hash: "new" }], declineChanged: [{ ddbKey: "f:tough", hash: "t2" }],
    character: [{ kind: "conflict", key: "hp.max", answer: "keep", reason: "house rule" }, { kind: "ddb-mismatch", key: "ac", answer: { sheet: 17 }, reason: "shield" }],
    review: { "cf:cs": "Per-turn pool", "cf:sa": "Nothing needed" },
  };
  const d = describeDecisions({ decisions, parsed, rowsByDb, linkHashes: { "f:tough-2": { export: "e2", row: "t" } }, priorHashes: { "f:wm-dyp": "old" } });
  assert.deepEqual(d.links, [{ ddbKey: "f:wm-dyp", name: "Weapon Mastery", pageId: "page-wm", rowName: "Weapon Mastery (Toki)" }, { ddbKey: "f:tough-2", name: "f:tough-2", pageId: "page-tough", rowName: "Tough" }]);
  assert.deepEqual(d.separate, [{ ddbKey: "f:alert-new", name: "Alert", otherKey: "f:alert-old", otherName: "Alert" }]);
  assert.deepEqual(d.accepted, [{ ddbKey: "f:wm-dyp", name: "Weapon Mastery", hash: "new" }]);
  assert.deepEqual(d.declined, [{ ddbKey: "f:tough", name: "Tough", hash: "t2", byLink: false }, { ddbKey: "f:tough-2", name: "f:tough-2", hash: "e2", byLink: true }]);
  assert.deepEqual(d.superseded, [{ ddbKey: "f:wm-dyp", name: "Weapon Mastery", hash: "old" }]);
  assert.equal(d.character.length, 2);
  assert.deepEqual(d.review, [{ ddbKey: "cf:cs", name: "Cunning Strike", value: "Per-turn pool" }, { ddbKey: "cf:sa", name: "Sneak Attack", value: "Nothing needed" }]);
});

test("the import report lists Ian's decisions, the review results worth a design and the plan's collisions", () => {
  const decided = {
    links: [{ ddbKey: "f:wm-dyp", name: "Weapon Mastery", pageId: "page-wm", rowName: "Weapon Mastery" }],
    separate: [{ ddbKey: "i:bp-dyp", name: "Backpack", otherKey: "i:bp-toki", otherName: "Backpack" }],
    accepted: [{ ddbKey: "f:wm-dyp", name: "Weapon Mastery", hash: "new" }], declined: [{ ddbKey: "f:x", name: "X", hash: "h", byLink: true }],
    superseded: [{ ddbKey: "f:wm-dyp", name: "Weapon Mastery", hash: "old" }],
    character: [{ kind: "conflict", key: "hp.max", answer: "keep", reason: "house rule" }, { kind: "ddb-mismatch", key: "ac", answer: { sheet: 17 }, reason: "shield" }],
    review: [{ ddbKey: "cf:cs", name: "Cunning Strike", value: "Per-turn pool" }, { ddbKey: "cf:sa", name: "Sneak Attack", value: "Nothing needed" }, { ddbKey: "cf:u", name: "Uncanny", value: "Unreviewed" }],
  };
  const plan = { collisions: [{ db: "feats", name: "Alert", rows: [{ pageId: "p1", ddbKey: "k1" }, { pageId: "p2", ddbKey: "k2" }] }] };
  const text = formatImportReport({ slug: "dyp", file: "x/dyp.json", envelope, r, now, decisions: { schema: "sync-decisions/1" }, decided, plan, characterName: "Dyp Schitt" });
  for (const s of ["Weapon Mastery (`f:wm-dyp`) -> \"Weapon Mastery\" (page-wm)", "Backpack (`i:bp-dyp`) kept separate from \"Backpack\" (`i:bp-toki`)",
    "accepted: Weapon Mastery (`f:wm-dyp`)", "declined: X (`f:x`)", "superseded: Weapon Mastery (`f:wm-dyp`)", "conflict `hp.max`: keep (house rule)",
    "ddb-mismatch `ac`: {\"sheet\":17} (shield)", "Cunning Strike: Per-turn pool (Dyp Schitt)", "Divine Smite", "\"Alert\" x2"]) assert.ok(text.includes(s), s);
  assert.ok(!text.includes("Sneak Attack"), "Nothing needed is not listed");
  assert.ok(!text.includes("Uncanny"), "Unreviewed is not listed");
});

test("writeImportReport writes a new file, and appends a dated re-run section to an existing one", () => {
  const dir = mkdtempSync(join(tmpdir(), "report-"));
  const file = join(dir, "imports", "2026-11-08-dyp.md");
  assert.equal(writeImportReport(file, "# Import: dyp\n\n## Plan\n\n```\n## Character\n```\n", now), "written");
  const first = readFileSync(file, "utf8");
  const later = new Date("2026-11-08T13:30:00Z");
  assert.equal(writeImportReport(file, "# Import: dyp\n\n## Plan\n\n```\n## Character\n```\n", later), "appended");
  const both = readFileSync(file, "utf8");
  assert.ok(both.startsWith(first), "the first run is kept");
  assert.match(both, /\n## Re-run 2026-11-08T13:30:00\.000Z\n/);
  const rerun = both.slice(both.indexOf("## Re-run"));
  assert.match(rerun, /^### Import: dyp$/m, "the re-run's headings sit under it");
  assert.match(rerun, /^#### Plan$/m);
  assert.match(rerun, /^## Character$/m, "text inside a code block is unchanged");
  assert.ok(existsSync(file));
  writeFileSync(file, "");
});
