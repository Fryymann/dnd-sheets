// Loads built sheets with the Notion connector mocked from tests/fixtures/<slug>/. Nothing here touches Notion.
import { test, expect } from "@playwright/test";
import { json, openLive, lastSavedState } from "./helpers.js";
import { validate } from "../src/schema/validate.mjs";

// Steps already missing on the prototype sheets (removed from DDB, per the Toki handoff).
const KNOWN_MISSING = { toki: [], bob: [] };

// Effects a play relies on but doesn't turn on itself (Thunder Leap assumes Jump is already on).
function assumedEffects(sd, play) {
  const needs = new Map(sd.entries.filter((e) => e.planner.requires || (e.action && e.action.requires)).map((e) => [e.key, e.planner.requires || e.action.requires]));
  const casts = new Map(sd.entries.filter((e) => e.spell && e.spell.effect).map((e) => [e.key, e.spell.effect]));
  const keys = play.steps.map((s) => s.k);
  const cast = new Set(keys.filter((k) => casts.has(k)).map((k) => casts.get(k)));
  return [...new Set(keys.filter((k) => needs.has(k)).map((k) => needs.get(k)))].filter((e) => !cast.has(e));
}

async function open(page, slug, { effectsOn = [], sheetData } = {}) {
  const state = { ...json(`tests/fixtures/${slug}/state.json`), effects: Object.fromEntries(effectsOn.map((e) => [e, true])), plan: { steps: [], vsDragon: false, from: null } };
  return openLive(page, slug, { state, ...(sheetData ? { sheetData } : {}) });
}

for (const slug of ["bob", "toki"]) {
  const sd = json(`tests/fixtures/${slug}/sheet-data.json`);

  test(`${slug}: loads with no page errors and shows when it was compiled`, async ({ page }) => {
    const errors = await open(page, slug);
    await expect(page.locator("#cname")).toHaveText(sd.identity.name);
    await expect(page.locator("#compiled")).toContainText("Compiled");
    expect(errors).toEqual([]);
  });

  for (const play of json(`tests/fixtures/${slug}/plays.json`).plays) {
    test(`${slug}: play "${play.name}" loads with no unexpected warnings`, async ({ page }) => {
      const errors = await open(page, slug, { effectsOn: assumedEffects(sd, play) });
      await page.locator(`.playchip[data-id="${play.id}"]`).click();
      await page.locator(`[data-act="play-load"][data-id="${play.id}"]`).click();
      await expect(page.locator("#plan")).not.toContainText("Nothing planned yet");
      const warns = (await page.locator("#plan .warns .warn").allInnerTexts())
        .filter((w) => !KNOWN_MISSING[slug].some((k) => w.includes(`"${k}"`)));
      expect(warns, warns.join("\n")).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test(`${slug}: auto-save writes valid sheet-state/1 to the State page`, async ({ page }) => {
    await open(page, slug);
    const play = json(`tests/fixtures/${slug}/plays.json`).plays[0];
    await page.locator(`.playchip[data-id="${play.id}"]`).click();
    await page.locator(`[data-act="play-load"][data-id="${play.id}"]`).click();
    await expect(page.locator("#syncText")).toContainText("Saved to Notion", { timeout: 5000 });
    const w = (await page.evaluate(() => window.__writes)).at(-1);
    expect(w.page_id).toBe(`st-${slug}`);
    const st = JSON.parse(w.new_str.match(/```json\n([\s\S]*?)\n```/)[1]);
    expect(validate("sheet-state/1", st)).toEqual({ ok: true });
    expect(st.schema).toBe("sheet-state/1");
    expect(st.plan.steps.map((s) => s.k)).toEqual(play.steps.map((s) => s.k));
    expect("pactUsed" in st).toBe(false); // no Pact Magic, no pact field

  });

  test(`${slug}: no horizontal overflow at phone width`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, slug);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("a legacy (2014) entry shows a 2014 chip in the list", async ({ page }) => {
  const sd = json("tests/fixtures/toki/sheet-data.json");
  const e = sd.entries.find((x) => x.kind === "spell");
  e.legacy = true;
  await open(page, "toki", { sheetData: sd });
  await expect(page.locator(".capwrap, #capwrap").locator(".chip.legacy").first()).toBeVisible();
});

test("toki: a Max HP bonus raises max and current HP, caps healing, and a long rest clears it", async ({ page }) => {
  const errors = await openLive(page, "toki");
  const max = json("tests/fixtures/toki/sheet-data.json").hp.max;
  const cur = json("tests/fixtures/toki/state.json").hp;
  await page.locator("#hpAmt").fill("40");
  await page.locator('[data-act="maxhp"]').click();
  await expect(page.locator(".hpline .max")).toHaveText("/ " + (max + 40));
  await expect(page.locator(".hpline .cur")).toHaveText(String(cur + 40));
  let st = await lastSavedState(page, "toki");
  expect(st.hpBonus).toBe(40);
  expect(st.hp).toBe(cur + 40);
  await page.locator("#hpAmt").fill("500");
  await page.locator('[data-act="heal"]').click();
  await expect(page.locator(".hpline .cur")).toHaveText(String(max + 40));
  await page.locator("#hpAmt").fill("0"); // 0 ends the bonus; current HP can't stay above the real max
  await page.locator('[data-act="maxhp"]').click();
  await expect(page.locator(".hpline .max")).toHaveText("/ " + max);
  await expect(page.locator(".hpline .cur")).toHaveText(String(max));
  await page.locator("#hpAmt").fill("40");
  await page.locator('[data-act="maxhp"]').click();
  await page.locator("#btnLong").click();
  await page.locator('[data-act="finish-long"]').click();
  await expect(page.locator(".hpline .max")).toHaveText("/ " + max);
  st = await lastSavedState(page, "toki");
  expect(st.hpBonus).toBe(0);
  expect(errors).toEqual([]);
});
