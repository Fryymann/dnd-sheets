// Loads built sheets with the Notion connector mocked from tests/fixtures/<slug>/. Nothing here touches Notion.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { buildPage } from "../scripts/build.mjs";
import { validate } from "../src/schema/validate.mjs";

const json = (p) => JSON.parse(readFileSync(p, "utf8"));
// Steps already missing on the prototype sheets (removed from DDB, per the Toki handoff).
const KNOWN_MISSING = { toki: ["act:inspired-strike", "act:war-caster-opportunity-spell"], bob: [] };

function setupFor(slug) {
  const character = json(`characters/${slug}.json`);
  const ids = { sheetData: `sd-${slug}`, state: `st-${slug}`, plays: `pl-${slug}` };
  const html = buildPage({ ...character, notion: { ...character.notion, ...ids } }, { mode: "live" });
  const pages = { [ids.sheetData]: json(`tests/fixtures/${slug}/sheet-data.json`), [ids.state]: json(`tests/fixtures/${slug}/state.json`), [ids.plays]: json(`tests/fixtures/${slug}/plays.json`) };
  return { character, ids, html, pages };
}

// Effects a play relies on but doesn't turn on itself (Thunder Leap assumes Jump is already on).
function assumedEffects(sd, play) {
  const needs = new Map(sd.entries.filter((e) => e.planner.requires || (e.action && e.action.requires)).map((e) => [e.key, e.planner.requires || e.action.requires]));
  const casts = new Map(sd.entries.filter((e) => e.spell && e.spell.effect).map((e) => [e.key, e.spell.effect]));
  const keys = play.steps.map((s) => s.k);
  const cast = new Set(keys.filter((k) => casts.has(k)).map((k) => casts.get(k)));
  return [...new Set(keys.filter((k) => needs.has(k)).map((k) => needs.get(k)))].filter((e) => !cast.has(e));
}

async function open(page, slug, { effectsOn = [], sheetData } = {}) {
  const { html, pages } = setupFor(slug);
  if (sheetData) pages[`sd-${slug}`] = sheetData;
  pages[`st-${slug}`] = { ...pages[`st-${slug}`], effects: Object.fromEntries(effectsOn.map((e) => [e, true])), plan: { steps: [], vsDragon: false, from: null } };
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/*", (r) => (r.request().url().startsWith("http://sheet.test/") ? r.fulfill({ contentType: "text/html", body: html }) : r.abort()));
  await page.addInitScript((pages) => {
    window.__writes = [];
    const fenced = (o) => ({ content: [], payload: { text: "Page\n```json\n" + JSON.stringify(o, null, 1) + "\n```\n" } });
    const mcp = {
      async callTool(server, tool, input) {
        if (server !== "Notion") throw { code: "server_not_connected" };
        if (tool === "notion-fetch") {
          if (!(input.id in pages)) throw { code: "tool_error", message: "unknown page " + input.id };
          return fenced(pages[input.id]);
        }
        if (tool === "notion-update-page") {
          window.__writes.push(input);
          pages[input.page_id] = JSON.parse(input.new_str.match(/```json\n([\s\S]*?)\n```/)[1]);
          return { content: [], payload: { ok: true } };
        }
        throw { code: "not_in_manifest" };
      },
    };
    window.claude = { use: async (n) => (n === "mcp" ? mcp : null) };
  }, pages);
  await page.goto("http://sheet.test/");
  await expect(page.locator("#syncText")).toContainText("Synced with Notion");
  return errors;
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
