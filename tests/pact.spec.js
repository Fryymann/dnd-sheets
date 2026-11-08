// Pact Magic slots and "Coming later" (locked) features, on Bob's fixture with a Sheet Data override. Nothing here
// touches Notion.
import { test, expect } from "@playwright/test";
import { json, openLive, lastSavedState } from "./helpers.js";
import { validate } from "../src/schema/validate.mjs";

const LOCKED = [
  { key: "class-feature:1001", name: "Reliable Talent", unlock: "Rogue 11", level: 11 },
  { key: "class-feature:1002", name: "Psychic Veil", unlock: "Rogue 13", level: 13 },
  { key: "class-feature:1003", name: "Mystic Arcanum", unlock: "Warlock 11", level: 11 },
];

function pactBob() {
  const sd = json("tests/fixtures/bob/sheet-data.json");
  sd.spellcasting.slots = [];
  sd.spellcasting.pact = { count: 2, level: 4 };
  sd.locked = LOCKED;
  return sd;
}
const bobState = (extra = {}) => ({ ...json("tests/fixtures/bob/state.json"), plan: { steps: [], vsDragon: false, from: null }, ...extra });
const open = (page, { sheetData = pactBob(), state = bobState() } = {}) => openLive(page, "bob", { sheetData, state });
const spellsTab = (page) => page.locator('[data-act="tab"][data-tab="spells"]').click();
const pactRow = (page) => page.locator(".slotrow.pact");

test("pact: the Spells tab shows a pact row and lists 1st-level spells as castable", async ({ page }) => {
  const errors = await open(page);
  await spellsTab(page);
  await expect(pactRow(page)).toHaveCount(1);
  await expect(pactRow(page).locator(".lbl")).toHaveText("Pact slots · 4th level");
  await expect(pactRow(page).locator(".pip")).toHaveCount(2);
  await expect(pactRow(page).locator(".reset")).toHaveText("2 left");
  await expect(page.locator(".panel table.grid", { hasText: "Guiding Bolt" })).toHaveCount(1);
  await expect(page.locator("#hiddenSpells")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("pact: spending a pip leaves 1 left; Short Rest and Long Rest each reset it", async ({ page }) => {
  await open(page);
  await spellsTab(page);
  await pactRow(page).locator(".pip").first().click();
  await expect(pactRow(page).locator(".reset")).toHaveText("1 left");
  const saved = await lastSavedState(page, "bob");
  expect(saved.pactUsed).toBe(1);
  expect(validate("sheet-state/1", saved)).toEqual({ ok: true });
  await page.locator('[data-act="short-rest"]').click();
  await page.locator('[data-act="finish-short"]').click();
  await expect(pactRow(page).locator(".reset")).toHaveText("2 left");
  await pactRow(page).locator(".pip").nth(1).click();
  await expect(pactRow(page).locator(".reset")).toHaveText("0 left");
  await page.locator('[data-act="long-rest"]').click();
  await page.locator('[data-act="finish-long"]').click();
  await expect(pactRow(page).locator(".reset")).toHaveText("2 left");
});

test("pact: casting from the Spells tab through the pact slot spends one", async ({ page }) => {
  await open(page);
  await spellsTab(page);
  const row = page.locator(".panel tr", { hasText: "Guiding Bolt" });
  await row.locator('[data-act="cast"]').click();
  await page.locator('.panel tr', { hasText: "Guiding Bolt" }).locator('[data-act="castlvl"][data-l="pact"]').click();
  await expect(pactRow(page).locator(".reset")).toHaveText("1 left");
});

test("pact: the planner's slot picker offers Pact (4th) and choosing it spends a pact slot", async ({ page }) => {
  await open(page);
  await page.locator('#capwrap [data-act="cap-add"][data-k="spell:guiding-bolt"]').first().click();
  const pick = page.locator("#plan select[data-step]");
  await expect(pick.locator("option", { hasText: "Pact (4th)" })).toHaveCount(1);
  await pick.selectOption("pact");
  await expect(page.locator("#plan .warns .warn")).toHaveCount(0);
  await page.locator('#plan [data-act="st-done"]').click();
  expect((await lastSavedState(page, "bob")).pactUsed).toBe(1);
  await page.locator('#plan [data-act="st-done"]').click();
  expect((await lastSavedState(page, "bob")).pactUsed).toBe(0);
});

test("pact: a saved play with a pact-cast spell shows the pact level on its chip and saves lvl pact", async ({ page }) => {
  await open(page);
  await page.locator('#capwrap [data-act="cap-add"][data-k="spell:guiding-bolt"]').first().click();
  await expect(page.locator("#plan select[data-step]")).toHaveValue("pact");
  await page.locator('[data-act="play-save-open"]').click();
  await page.locator("#playName").fill("Pact bolt");
  await page.locator('[data-act="play-save"]').click();
  const chip = page.locator(".playcard .pstep", { hasText: "Guiding Bolt" });
  await expect(chip).toHaveText("Guiding Bolt (pact 4th)");
  await expect(page.locator(".playcard")).not.toContainText("undefined");
  await expect.poll(async () => (await page.evaluate(() => window.__writes)).filter((w) => w.page_id === "pl-bob").length).toBeGreaterThan(0);
  const w = (await page.evaluate(() => window.__writes)).filter((x) => x.page_id === "pl-bob").at(-1);
  const plays = JSON.parse(w.new_str.match(/```json\n([\s\S]*?)\n```/)[1]);
  expect(plays.plays.find((p) => p.name === "Pact bolt").steps).toEqual([{ k: "spell:guiding-bolt", lvl: "pact" }]);
});

test("pact: the planner treats pact slots like slots (one slot spell per turn; not more than you have)", async ({ page }) => {
  await open(page);
  for (const k of ["spell:guiding-bolt", "spell:cure-wounds", "spell:false-life"]) await page.locator(`#capwrap [data-act="cap-add"][data-k="${k}"]`).first().click();
  const warns = page.locator("#plan .warns");
  await expect(warns).toContainText("Two spells use slots");
  await expect(warns).toContainText("Plan needs 3 pact slots; 2 left.");
});

test("locked: the Features tab has a closed Coming later group listing them in level order", async ({ page }) => {
  const errors = await open(page);
  await page.locator('[data-act="tab"][data-tab="features"]').click();
  const cl = page.locator("details#comingLater");
  await expect(cl).toHaveCount(1);
  expect(await cl.evaluate((d) => d.open)).toBe(false);
  await expect(cl.locator("summary")).toContainText("Coming later (3)");
  await cl.locator("summary").click();
  const items = cl.locator(".item");
  await expect(items).toHaveCount(3);
  expect(await items.allInnerTexts()).toEqual([
    expect.stringMatching(/Mystic Arcanum[\s\S]*Warlock 11/),
    expect.stringMatching(/Reliable Talent[\s\S]*Rogue 11/),
    expect.stringMatching(/Psychic Veil[\s\S]*Rogue 13/),
  ]);
  expect(errors).toEqual([]);
});

for (const slug of ["bob", "toki"]) {
  test(`${slug}: unchanged fixture has no pact row and no Coming later group`, async ({ page }) => {
    const errors = await openLive(page, slug);
    await page.locator('[data-act="tab"][data-tab="spells"]').click();
    await expect(page.locator(".slotrow").first()).toBeVisible();
    await expect(page.locator(".slotrow.pact")).toHaveCount(0);
    await page.locator('[data-act="tab"][data-tab="features"]').click();
    await expect(page.locator("#comingLater")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("pact: with regular slots too, the picker defaults to a regular slot and choosing Pact spends the pact slot instead", async ({ page }) => {
  const sheetData = pactBob(); sheetData.spellcasting.slots = [3];
  await open(page, { sheetData });
  await page.locator('#capwrap [data-act="cap-add"][data-k="spell:guiding-bolt"]').first().click();
  const pick = page.locator("#plan select[data-step]");
  await expect(pick).toHaveValue("1");
  await pick.selectOption("pact");
  await page.locator('#plan [data-act="st-done"]').click();
  const st = await lastSavedState(page, "bob");
  expect(st.pactUsed).toBe(1);
  expect(st.slotsUsed).toEqual([2]); // the fixture's, untouched
});

test("pact: a Live State without pactUsed loads with none spent", async ({ page }) => {
  const state = bobState(); delete state.pactUsed;
  const errors = await open(page, { state });
  await spellsTab(page);
  await expect(pactRow(page).locator(".reset")).toHaveText("2 left");
  expect(errors).toEqual([]);
});

test("pact: the Spells and Features tabs have no horizontal overflow at phone width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  for (const t of ["spells", "features"]) {
    await page.locator(`[data-act="tab"][data-tab="${t}"]`).click();
    if (t === "features") await page.locator("#comingLater summary").click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
});

test("pact: a saved pactUsed is read back and clamped to the slot count", async ({ page }) => {
  await open(page, { state: bobState({ pactUsed: 5 }) });
  await spellsTab(page);
  await expect(pactRow(page).locator(".reset")).toHaveText("0 left");
});
