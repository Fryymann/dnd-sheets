// Standalone (friend) sheets: data embedded, state and edits in the browser, no Notion.
import { test, expect } from "@playwright/test";
import { json } from "./helpers.js";
import { buildPage } from "../scripts/build.mjs";
import { validate } from "../src/schema/validate.mjs";

const SLUG = "bob";
const character = json(`characters/${SLUG}.json`);
const baseSD = () => json(`tests/fixtures/${SLUG}/sheet-data.json`);
const plays = json(`tests/fixtures/${SLUG}/plays.json`);
const page1 = (sd = baseSD()) => buildPage({ ...character, mode: "standalone" }, { mode: "standalone", sheetData: sd, plays });

// downloads: "ok" records saves; "none" makes use("downloads") resolve null.
async function openStandalone(page, html, { downloads = "ok", seed = null } = {}) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/*", (r) => (r.request().url().startsWith("http://sheet.test/") ? r.fulfill({ contentType: "text/html; charset=utf-8", body: html }) : r.abort()));
  await page.addInitScript(({ downloads, seed }) => {
    window.__uses = []; window.__saved = [];
    if (seed && !sessionStorage.getItem("seeded")) { for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, JSON.stringify(v)); sessionStorage.setItem("seeded", "1"); }
    const dl = { save: async (req) => { window.__saved.push(req); } };
    window.claude = { use: async (n) => { window.__uses.push(n); return n === "downloads" && downloads === "ok" ? dl : null; } };
  }, { downloads, seed });
  await page.goto("http://sheet.test/");
  await expect(page.locator("#syncText")).toContainText("Saved on this device");
  return errors;
}

async function setIntent(page, key, intent) {
  await page.locator(`#capwrap [data-act="rules"][data-k="${key}"]`).click();
  await page.locator(`[data-act="ed-intent"][data-k="${key}"][data-v="${intent}"]`).click();
}

test("a standalone sheet never asks for Notion", async ({ page }) => {
  const errors = await openStandalone(page, page1());
  expect(await page.evaluate(() => window.__uses)).not.toContain("mcp");
  expect(errors).toEqual([]);
});

test("changing an entry's intent persists across a reload", async ({ page }) => {
  await openStandalone(page, page1());
  await setIntent(page, "spell:faerie-fire", "Control");
  await page.reload();
  await expect(page.locator("#syncText")).toContainText("Saved on this device");
  const row = page.locator("#capwrap .cap", { has: page.locator('[data-k="spell:faerie-fire"]') }).first();
  await expect(row.locator(".intents")).toContainText("Control");
});

test("Export my changes saves a valid sheet-edits/1 file with the override", async ({ page }) => {
  await openStandalone(page, page1());
  await setIntent(page, "spell:faerie-fire", "Control");
  await page.locator('[data-act="export-changes"]').click();
  await expect.poll(() => page.evaluate(() => window.__saved.length)).toBe(1);
  const saved = (await page.evaluate(() => window.__saved))[0];
  expect(saved.filename).toMatch(/^bob-changes-\d{4}-\d{2}-\d{2}\.json$/);
  const edits = JSON.parse(saved.data);
  expect(validate("sheet-edits/1", edits)).toEqual({ ok: true });
  expect(edits.overrides["spell:faerie-fire"].intent).toContain("Control");
  expect(edits.state.schema).toBe("sheet-state/1");
});

test("an edit already baked into a rebuilt sheet drops out of the overlay", async ({ page }) => {
  const sd = baseSD();
  const ff = sd.entries.find((e) => e.key === "spell:faerie-fire");
  ff.intent = ["Buff", "Reveal", "Control"];
  const seed = { "sheet:bob:edits": { schema: "sheet-edits/1", slug: "bob", builtAt: "2026-11-01T00:00:00Z", overrides: { "spell:faerie-fire": { intent: ["Buff", "Reveal", "Control"] } }, plays: [] } };
  await openStandalone(page, page1(sd), { seed });
  const overlay = await page.evaluate(() => JSON.parse(localStorage.getItem("sheet:bob:edits")));
  expect(overlay.overrides["spell:faerie-fire"]).toBeUndefined();
});

test("an edit for something no longer on the sheet is listed as orphaned, not dropped", async ({ page }) => {
  const seed = { "sheet:bob:edits": { schema: "sheet-edits/1", slug: "bob", builtAt: "2026-11-01T00:00:00Z", overrides: { "spell:removed-spell": { intent: ["Buff"] } }, plays: [] } };
  await openStandalone(page, page1(), { seed });
  await page.locator('[data-act="tab"][data-tab="features"]').click();
  await expect(page.locator("#orphans")).toContainText("spell:removed-spell");
  const overlay = await page.evaluate(() => JSON.parse(localStorage.getItem("sheet:bob:edits")));
  expect(overlay.overrides["spell:removed-spell"]).toBeTruthy();
});

test("without the downloads capability, the export shows as text to copy", async ({ page }) => {
  await openStandalone(page, page1(), { downloads: "none" });
  await page.locator('[data-act="export-changes"]').click();
  const box = page.locator("#exportText");
  await expect(box).toBeVisible();
  expect(validate("sheet-edits/1", JSON.parse(await box.inputValue()))).toEqual({ ok: true });
});

test("live sheets don't show the export button", async ({ page }) => {
  const { openLive } = await import("./helpers.js");
  await openLive(page, "bob");
  await expect(page.locator('[data-act="export-changes"]')).toHaveCount(0);
});

test("the export records each built-in play's hash, matching the merge's playHash", async ({ page }) => {
  const { playHash } = await import("../src/import/play-hash.mjs");
  await openStandalone(page, page1());
  await page.locator('[data-act="export-changes"]').click();
  await expect.poll(() => page.evaluate(() => window.__saved.length)).toBe(1);
  const edits = JSON.parse((await page.evaluate(() => window.__saved))[0].data);
  expect(edits.basePlays).toEqual(plays.plays.map((p) => ({ id: p.id, hash: playHash(p) })));
});

test("a timing edit on an attack takes effect", async ({ page }) => {
  await openStandalone(page, page1());
  await page.locator('#capwrap [data-act="rules"][data-k="atk:blackrazor"]').click();
  await page.locator('[data-ed-timing="atk:blackrazor"]').selectOption("Bonus Action");
  const row = page.locator("#capwrap .cap", { has: page.locator('[data-k="atk:blackrazor"]') }).first();
  await expect(row).toHaveClass(/t-bon/);
});
