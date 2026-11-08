import { test, expect } from "@playwright/test";
import { json, openLive, lastSavedState } from "./helpers.js";
import { buildPage } from "../scripts/build.mjs";

test("bob: the Atlas box shows, and toggling maps and editing holders save under state.modules.atlas", async ({ page }) => {
  const errors = await openLive(page, "bob");
  const savesTab = page.locator('[data-act="tab"][data-tab="saves"]');
  if (await savesTab.isVisible()) await savesTab.click(); // on phones the side column is a tab
  const box = page.locator(".box.atlas").first();
  await expect(box).toBeVisible();
  await expect(page.locator("#atlasHolders").first()).toHaveValue("Lobo"); // migrated from the old state.atlas
  await box.locator('[data-act="atlas-on"]').click();
  let st = await lastSavedState(page, "bob");
  expect(st.modules.atlas.on).toBe(false);
  expect(st.atlas).toBeUndefined();
  await page.locator("#atlasHolders").first().fill("Lobo, Taz");
  await page.locator("#atlasHolders").first().blur();
  st = await lastSavedState(page, "bob");
  expect(st.modules.atlas.holders).toEqual(["Lobo", "Taz"]);
  expect(errors).toEqual([]);
});

test("bob: Tinker's Magic in Inventory saves made items under state.modules.tinker", async ({ page }) => {
  await openLive(page, "bob");
  await page.locator('[data-act="tab"][data-tab="inventory"]').click();
  await page.locator('[data-act="tink-sel"][data-name="Rope"]').click();
  await page.locator('[data-act="tink-make"]').click();
  const st = await lastSavedState(page, "bob");
  expect(st.modules.tinker.made).toEqual(["Rope"]);
  expect(st.tinkered).toBeUndefined();
});

test("toki: the Mounts tab shows Alduin, and his HP saves under state.modules.mounts", async ({ page }) => {
  const errors = await openLive(page, "toki");
  await page.locator('[data-act="tab"][data-tab="mounts"]').click();
  await expect(page.getByRole("heading", { name: "Alduin" })).toBeVisible();
  await page.locator('[data-xamt="alduin"]').fill("5");
  await page.locator('[data-act="x-dmg"][data-id="alduin"]').click();
  const st = await lastSavedState(page, "toki");
  const max = json("tests/fixtures/toki/sheet-data.json").modules.mounts.config.extras.find((x) => x.id === "alduin").hp;
  expect(st.modules.mounts.hp.alduin).toBe(max - 5);
  expect(errors).toEqual([]);
});

test("toki: Target is a Dragon adds the Dragonlance's anti-dragon dice to the plan", async ({ page }) => {
  const sd = json("tests/fixtures/toki/sheet-data.json");
  const lance = sd.entries.find((e) => e.key === "atk:dragonlance");
  const state = { ...json("tests/fixtures/toki/state.json"), plan: { steps: [{ id: "s1", k: "atk:dragonlance" }], vsDragon: false } };
  await openLive(page, "toki", { state });
  const step = page.locator("#plan .step").first();
  await expect(step).not.toContainText(lance.attack.vsDragon.dmg);
  await page.locator('[data-act="plan-dragon"]').click();
  await expect(page.locator("#plan .step").first()).toContainText(lance.attack.vsDragon.dmg);
});

test("each page carries only its own modules", () => {
  const html = (slug) => buildPage(json(`characters/${slug}.json`), { mode: "live" });
  const bob = html("bob"), toki = html("toki");
  expect(bob).toContain('id: "atlas"');
  expect(bob).not.toContain('id: "mounts"');
  expect(toki).toContain('id: "mounts"');
  expect(toki).not.toContain('id: "atlas"');
});

test("bob: a spell above his highest slot (Blackrazor's Haste, 3rd) is hidden and the Spells tab says why", async ({ page }) => {
  await openLive(page, "bob");
  await expect(page.locator('#capwrap [data-k="spell:haste"]')).toHaveCount(0);
  await page.locator('[data-act="tab"][data-tab="spells"]').click();
  await expect(page.locator("#hiddenSpells")).toContainText("Haste");
  await expect(page.locator("#hiddenSpells")).toContainText("3rd");
});

test("bob: once he has 3rd-level slots, Haste shows up", async ({ page }) => {
  const sheetData = json("tests/fixtures/bob/sheet-data.json");
  sheetData.spellcasting.slots = [4, 3, 2];
  const state = { ...json("tests/fixtures/bob/state.json"), slotsUsed: [0, 0, 0] };
  await openLive(page, "bob", { sheetData, state });
  await expect(page.locator('#capwrap [data-k="spell:haste"]').first()).toBeVisible();
  await page.locator('[data-act="tab"][data-tab="spells"]').click();
  await expect(page.locator("#hiddenSpells")).toHaveCount(0);
});
