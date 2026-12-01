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
  expect(st.modules.mounts.hp.alduin).toBe(300 - 5); // 150 + 10 x level 15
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

// ---- Riding a mount (Mounts module) ----
const rideState = (extra = {}, plan) => {
  const base = json("tests/fixtures/toki/state.json");
  return { ...base, modules: { ...base.modules, mounts: { hp: {}, riding: "braegor", independent: false, strike: false, ...extra } }, ...(plan ? { plan: { steps: plan, vsDragon: false } } : {}) };
};

test("toki: mounting Braegor shows the banner and his Speed, and saves who you ride", async ({ page }) => {
  const errors = await openLive(page, "toki");
  await expect(page.locator(".mntbar")).toContainText("On foot");
  await page.locator('[data-act="tab"][data-tab="mounts"]').click();
  await page.locator('.xcard [data-act="mnt-ride"][data-id="braegor"]').click();
  await expect(page.locator(".mntbar")).toContainText("Mounted");
  await expect(page.locator(".mntbar")).toContainText("Braegor");
  await expect(page.locator(".mntbar")).toContainText("controlled");
  await expect(page.locator("#vitals")).toContainText("60");
  await expect(page.locator("#vitals")).toContainText("fly 90");
  let st = await lastSavedState(page, "toki");
  expect(st.modules.mounts.riding).toBe("braegor");
  await page.locator('.mntbar [data-act="mnt-dismount"]').click();
  await expect(page.locator(".mntbar")).toContainText("On foot");
  st = await lastSavedState(page, "toki");
  expect(st.modules.mounts.riding).toBeNull();
  expect(errors).toEqual([]);
});

test("toki: the banner lists Mounted Combatant's perks, and the independent switch changes the mount's rules", async ({ page }) => {
  await openLive(page, "toki", { state: rideState() });
  const bar = page.locator(".mntbar");
  await expect(bar).toContainText("Veer");
  await expect(bar).toContainText("Leap Aside");
  await expect(bar).toContainText("Medium or smaller");
  await expect(bar).toContainText("can only Dash, Disengage or Dodge");
  await expect(bar).toContainText("Spells you cast on yourself also affect Braegor");
  await page.locator('[data-act="mnt-indep"]').click();
  await expect(bar).toContainText("keeps its own place in the initiative order");
  const st = await lastSavedState(page, "toki");
  expect(st.modules.mounts.independent).toBe(true);
});

test("toki: Mounted Strike gives a planned attack advantage only while it's on", async ({ page }) => {
  await openLive(page, "toki", { state: rideState({}, [{ id: "s1", k: "atk:dragonlance" }]) });
  await expect(page.locator("#plan .step").first()).not.toContainText("Mounted Strike");
  await page.locator('[data-act="mnt-strike"]').click();
  await expect(page.locator("#plan .step").first()).toContainText("Mounted Strike");
});

test("toki: planned movement uses the mount's Speed, and a Mount step counts for the steps after it", async ({ page }) => {
  const move = (amt) => ({ id: "m1", k: "uni:move", amt });
  // On foot, 80 ft is too far.
  await openLive(page, "toki", { state: { ...rideState({ riding: null }, [move("80")]) } });
  await expect(page.locator("#plan")).toContainText("80 ft of movement planned and you have 30");
  // Riding Braegor (fly 90), it is fine.
  const riding = await page.context().newPage();
  await openLive(riding, "toki", { state: rideState({}, [move("80")]) });
  await expect(riding.locator("#plan")).not.toContainText("ft of movement planned");
  // Not yet riding, but the plan mounts first.
  const planned = await page.context().newPage();
  await openLive(planned, "toki", { state: rideState({ riding: null }, [{ id: "m0", k: "mnt:mount:braegor" }, move("80")]) });
  await expect(planned.locator("#plan")).not.toContainText("ft of movement planned");
});

test("toki: ticking a Mount step mounts, unticking undoes it, and a second Mount warns", async ({ page }) => {
  await openLive(page, "toki", { state: rideState({ riding: null }, [{ id: "m0", k: "mnt:mount:alduin" }]) });
  await page.locator('[data-act="st-done"][data-id="m0"]').click();
  await expect(page.locator(".mntbar")).toContainText("Alduin");
  let st = await lastSavedState(page, "toki");
  expect(st.modules.mounts.riding).toBe("alduin");
  await page.locator('[data-act="st-done"][data-id="m0"]').click();
  await expect(page.locator(".mntbar")).toContainText("On foot");
  st = await lastSavedState(page, "toki");
  expect(st.modules.mounts.riding).toBeNull();

  const again = await page.context().newPage();
  await openLive(again, "toki", { state: rideState({}, [{ id: "m1", k: "mnt:mount:alduin" }]) });
  await expect(again.locator("#plan")).toContainText("Dismount Braegor before you mount Alduin");
});

test("toki: a long rest dismounts", async ({ page }) => {
  await openLive(page, "toki", { state: rideState() });
  await expect(page.locator(".mntbar")).toContainText("Mounted");
  await page.locator("#btnLong").click();
  await page.locator('[data-act="finish-long"]').click();
  await expect(page.locator(".mntbar")).toContainText("On foot");
});

// ---- Companion stat blocks with formulas (Alduin) ----
const alduinCard = (page) => page.locator('section.xcard[aria-label="Alduin"]');

test("toki: Alduin's numbers come from Toki's proficiency bonus and level", async ({ page }) => {
  const errors = await openLive(page, "toki");
  await page.locator('[data-act="tab"][data-tab="mounts"]').click();
  const card = alduinCard(page);
  await expect(card.locator(".xv").first()).toContainText("22"); // 14 + PB 5 + 3
  await expect(card.locator(".xhp")).toContainText("300"); // 150 + 10 x 15
  await expect(card).toContainText("save +8"); // STR 16: +3 mod + PB 5
  await expect(card).toContainText("save +5"); // INT 10
  await expect(card).toContainText("Passive Perception 16");
  await expect(card).toContainText("DEX save DC 16");
  await expect(card.locator('[data-act="x-hit"]').first()).toHaveText("+8");
  await expect(card.locator('[data-act="x-roll"]').first()).toHaveText("2d6+3");
  expect(errors).toEqual([]);
});

test("toki: raising Toki's proficiency bonus and level moves Alduin's numbers", async ({ page }) => {
  const sd = json("tests/fixtures/toki/sheet-data.json");
  sd.prof = 6; sd.identity.level = 17;
  const errors = await openLive(page, "toki", { sheetData: sd });
  await page.locator('[data-act="tab"][data-tab="mounts"]').click();
  const card = alduinCard(page);
  await expect(card.locator(".xv").first()).toContainText("23");
  await expect(card.locator(".xhp")).toContainText("320");
  await expect(card.locator('[data-act="x-hit"]').first()).toHaveText("+9");
  await expect(card).toContainText("DEX save DC 17");
  expect(errors).toEqual([]);
});

test("toki: a formula that can't be read shows a warning and doesn't break the sheet", async ({ page }) => {
  const sd = json("tests/fixtures/toki/sheet-data.json");
  sd.modules.mounts.config.extras.find((x) => x.id === "alduin").ac = "14 + BOGUS";
  const errors = await openLive(page, "toki", { sheetData: sd });
  await page.locator('[data-act="tab"][data-tab="mounts"]').click();
  await expect(alduinCard(page)).toContainText("Can't read: ac: 14 + BOGUS");
  await expect(page.locator('section.xcard[aria-label="Braegor"]')).toContainText("18");
  expect(errors).toEqual([]);
});
