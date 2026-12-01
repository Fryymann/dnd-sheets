// Prepared spells on the Actions tab (timing groups and the Attacks table) and in the Turn tab, on Bob's fixture
// with a Sheet Data override that adds spells carrying the compiled fields (prepared, attack, save, dice, parts).
// Nothing here touches Notion.
import { test, expect } from "@playwright/test";
import { json, openLive } from "./helpers.js";

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const spellEntry = (name, timing, spell) => ({
  key: "spell:" + slug(name), kind: "spell", name, timing, intent: ["Damage"], planner: {}, src: "Wizard",
  rules: { meta: "", text: name + " rules text." }, legacy: false, overridden: [], spell,
});

function bobSpells() {
  const sd = json("tests/fixtures/bob/sheet-data.json");
  sd.spellcasting.slots = [4, 3, 3, 1];
  sd.resources.push({ id: "misty-step-free", name: "Free Misty Step", max: 1, reset: "LR" });
  sd.entries.push(
    spellEntry("Shield", "Reaction", { lvl: 1, range: "Self", prepared: true }),
    spellEntry("Grease", "Action", { lvl: 1, range: "60 ft", save: "DEX", prepared: false }),
    spellEntry("Ray of Frost", "Action", { lvl: 0, range: "60 ft", attack: true, dice: { base: "3d8", type: "cold", onHit: true }, prepared: true }),
    spellEntry("Fireball", "Action", { lvl: 3, range: "150 ft", save: "DEX", dice: { base: "8d6", per: "1d6", type: "fire" }, prepared: true }),
    spellEntry("Ice Storm", "Action", { lvl: 4, range: "300 ft", save: "DEX", parts: [{ base: "2d10", per: "1d10", type: "bludgeoning" }, { base: "4d6", type: "cold" }], prepared: true }),
    spellEntry("Misty Step", "Bonus Action", { lvl: 2, range: "Self", free: "misty-step-free", prepared: true }),
  );
  return sd;
}
const bobState = (plan = { steps: [], vsDragon: false, from: null }) => ({ ...json("tests/fixtures/bob/state.json"), plan });
const open = (page, { sheetData = bobSpells(), state = bobState() } = {}) => openLive(page, "bob", { sheetData, state });
const actionsTab = (page) => page.locator('[data-act="tab"][data-tab="actions"]').click();
const sect = (page, title) => page.locator(".panel .sect").filter({ has: page.locator("h3", { hasText: new RegExp("^" + title) }) });
const nameIn = (loc, key) => loc.locator(`[data-act="rules"][data-k="${key}"]`);
const attackRow = (page, name) => sect(page, "Attacks").locator("tbody tr", { hasText: name });
const sd0 = json("tests/fixtures/bob/sheet-data.json");
const intMod = Math.floor((sd0.abilities.INT - 10) / 2);
const spellAtk = sd0.prof + intMod, spellDC = 8 + sd0.prof + intMod;

test("a prepared Reaction spell shows under Reactions with a SPELL tag; an unprepared one does not", async ({ page }) => {
  const errors = await open(page);
  await actionsTab(page);
  const reactions = sect(page, "Reactions");
  const shield = reactions.locator(".item", { has: nameIn(page, "spell:shield") });
  await expect(shield).toHaveCount(1);
  await expect(shield.locator(".tag.stag")).toHaveText("1st");
  await expect(nameIn(page.locator(".panel"), "spell:grease")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a spell attack and a damaging save spell join the Attacks table with spell to-hit and DC", async ({ page }) => {
  await open(page);
  await actionsTab(page);
  const ray = attackRow(page, "Ray of Frost");
  await expect(ray).toHaveCount(1);
  await expect(ray.locator(".tag.stag")).toHaveText("Cantrip");
  await expect(ray).toContainText("+" + spellAtk);
  await expect(ray.locator('[data-act="sdmg"]')).toHaveText("3d8");
  await expect(ray).toContainText("cold");
  const fb = attackRow(page, "Fireball");
  await expect(fb).toHaveCount(1);
  await expect(fb).toContainText("DEX " + spellDC);
  await expect(fb.locator('[data-act="sdmg"]')).toHaveText("8d6");
  await expect(fb).toContainText("150 ft");
  // A save spell without damage (Grease is unprepared anyway) and a utility spell stay out of the table.
  await expect(attackRow(page, "Misty Step")).toHaveCount(0);
  // The to-hit button rolls the spell attack.
  await ray.locator('[data-act="satk"]').click();
  await expect(page.locator("#lastRoll")).toContainText("Ray of Frost to hit");
});

test("a spell with parts shows each part and never a sum", async ({ page }) => {
  await open(page);
  await actionsTab(page);
  const row = attackRow(page, "Ice Storm");
  await expect(row).toHaveCount(1);
  await expect(row.locator('[data-act="sdmg"]')).toHaveText(["2d10", "4d6"]);
  await expect(row).toContainText("bludgeoning");
  await expect(row).toContainText("cold");
  await expect(row).not.toContainText("2d10+4d6");
  await expect(row).not.toContainText("2d10 + 4d6");
  // One part rolls on its own.
  await row.locator('[data-act="sdmg"]').nth(1).click();
  await expect(page.locator("#lastRoll .t")).toHaveText("Ice Storm cold damage");
});

test("casting a spell with parts from the Spells tab rolls each part separately", async ({ page }) => {
  await open(page);
  await page.locator('[data-act="tab"][data-tab="spells"]').click();
  const row = page.locator(".panel tr", { hasText: "Ice Storm" });
  await row.locator('[data-act="cast"]').click();
  await page.locator(".panel tr", { hasText: "Ice Storm" }).locator('[data-act="castlvl"][data-l="4"]').click();
  await expect(page.locator("#lastRoll .t")).toHaveText("Ice Storm 4th cold");
  await expect(page.locator("#history .rollcard").first().locator(".t")).toHaveText("Ice Storm 4th bludgeoning");
});

test("the Spells: on chip hides every spell from the Actions tab, and is remembered", async ({ page }) => {
  await open(page);
  await actionsTab(page);
  const panel = page.locator(".panel");
  const chip = page.locator('[data-act="act-spells"]');
  await expect(chip).toHaveText("Spells: on");
  await expect(nameIn(panel, "spell:shield")).toHaveCount(1);
  await expect(nameIn(panel, "spell:ray-of-frost")).toHaveCount(2); // Actions group and Attacks table
  await chip.click();
  await expect(chip).toHaveText("Spells: off");
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  await expect(nameIn(panel, "spell:shield")).toHaveCount(0);
  await expect(nameIn(panel, "spell:ray-of-frost")).toHaveCount(0);
  await expect(panel.locator(".tag.stag")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("#syncText")).toContainText("Synced with Notion");
  await actionsTab(page);
  await expect(page.locator('[data-act="act-spells"]')).toHaveText("Spells: off");
  await expect(nameIn(page.locator(".panel"), "spell:shield")).toHaveCount(0);
  await expect(nameIn(page.locator(".panel"), "spell:ray-of-frost")).toHaveCount(0);
});

test("a free cast shows its uses left beside the spell", async ({ page }) => {
  await open(page);
  await actionsTab(page);
  const misty = sect(page, "Bonus Actions").locator(".item", { has: nameIn(page, "spell:misty-step") });
  await expect(misty).toHaveCount(1);
  await expect(misty.locator(".tag.stag")).toHaveText("2nd");
  await expect(misty).toContainText("Free 1/1");
});

test("the Turn tab's list leaves out unprepared spells", async ({ page }) => {
  await open(page);
  const caps = page.locator("#capwrap");
  await expect(caps.locator('[data-act="cap-add"][data-k="spell:shield"]')).toHaveCount(1);
  await expect(caps.locator('[data-act="cap-add"][data-k="spell:grease"]')).toHaveCount(0);
  await expect(page.locator("section.caps")).toContainText("Everything Bob can do");
});

test("a plan step with an unprepared spell warns that it isn't prepared, not that it's missing", async ({ page }) => {
  const errors = await open(page, { state: bobState({ steps: [{ k: "spell:grease" }], vsDragon: false, from: null }) });
  const warns = page.locator("#plan .warns");
  await expect(warns).toContainText("Grease isn't prepared.");
  await expect(warns).not.toContainText("isn't in Bob's build");
  // Warn, never block: the step keeps its name, slot picker and controls, and can be played.
  const step = page.locator("#plan .step");
  await expect(step).toHaveCount(1);
  await expect(step).not.toHaveClass(/miss/);
  await expect(step.locator('[data-act="rules"][data-k="spell:grease"]')).toHaveText(/Grease/);
  await expect(step).toContainText("Not prepared");
  await expect(step).toContainText("DEX save DC " + spellDC);
  await expect(step.locator("select[data-step]")).toHaveCount(1);
  await step.locator('[data-act="st-done"]').click();
  await expect(page.locator('#plan [data-act="st-done"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#plan .warns")).toContainText("Grease isn't prepared.");
  // Saved as a play, its chip shows the name (warning style), not the missing style.
  await page.locator('[data-act="play-save-open"]').click();
  await page.locator("#playName").fill("Grease them");
  await page.locator('[data-act="play-save"]').click();
  const chip = page.locator(".playcard", { hasText: "Grease them" }).locator(".pstep");
  await expect(chip).toHaveText("Grease");
  await expect(chip).toHaveClass(/unprep/);
  await expect(chip).not.toHaveClass(/miss/);
  expect(errors).toEqual([]);
});

test("a turn:false spell attack appears in its timing group but gets no Attacks-table spell row", async ({ page }) => {
  await open(page);
  await actionsTab(page);
  // Bob's Booming Blade spell has turn:false and attack:true; his Booming Blade attack row covers it.
  await expect(sect(page, "Actions").locator(".item", { has: nameIn(page, "spell:booming-blade") })).toHaveCount(1);
  await expect(nameIn(sect(page, "Attacks"), "spell:booming-blade")).toHaveCount(0);
  await expect(nameIn(sect(page, "Attacks"), "atk:booming-blade")).toHaveCount(1);
});

test("a planned spell with parts shows and rolls each part on its own, and adds nothing to the average", async ({ page }) => {
  await open(page, { state: bobState({ steps: [{ k: "spell:ice-storm", lvl: 4 }], vsDragon: false, from: null }) });
  const step = page.locator("#plan .step");
  await expect(step.locator(".math")).toContainText("2d10 bludgeoning");
  await expect(step.locator(".math")).toContainText("4d6 cold");
  await expect(step).not.toContainText("2d10+4d6");
  await expect(step.locator('[data-act="st-dmg"]')).toHaveText(["2d10", "4d6"]);
  await expect(page.locator("#plan .avg")).toHaveCount(0);
  await step.locator('[data-act="st-dmg"]').nth(0).click();
  await expect(page.locator("#lastRoll .t")).toHaveText("Ice Storm bludgeoning damage");
  await step.locator('[data-act="st-dmg"]').nth(1).click();
  await expect(page.locator("#lastRoll .t")).toHaveText("Ice Storm cold damage");
});

test("the Actions tab with spells has no horizontal page scroll at 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page);
  await actionsTab(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
