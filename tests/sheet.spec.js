// Loads a built sheet with the Notion connector mocked from tests/fixtures/<slug>/.
// Nothing here touches the real Notion pages.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const SLUG = "bob";
const cfg = JSON.parse(readFileSync(`characters/${SLUG}.json`, "utf8")).notion;
const fx = (n) => JSON.parse(readFileSync(`tests/fixtures/${SLUG}/${n}.json`, "utf8"));
const pages = { [cfg.buildId]: fx("build"), [cfg.stateId]: fx("state"), [cfg.playsId]: fx("plays"), [cfg.rulesId]: fx("rules") };

// Same skeleton the Artifact tool wraps a published page in.
const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body>' +
  readFileSync(`dist/${SLUG}.html`, "utf8") + "</body></html>";

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Effects a play relies on but doesn't cast itself (Thunder Leap assumes Jump is already on).
function assumedEffects(play) {
  const b = fx("build");
  const needs = new Map((b.actions || []).filter((a) => a.requires).map((a) => ["act:" + slug(a.name), a.requires]));
  const casts = new Map((b.spells || []).filter((s) => s.effect).map((s) => ["spell:" + slug(s.name), s.effect]));
  const keys = play.steps.map((s) => s.k);
  const cast = new Set(keys.filter((k) => casts.has(k)).map((k) => casts.get(k)));
  return [...new Set(keys.filter((k) => needs.has(k)).map((k) => needs.get(k)))].filter((e) => !cast.has(e));
}

async function open(page, effectsOn = []) {
  const state = { ...pages[cfg.stateId], effects: Object.fromEntries(effectsOn.map((e) => [e, true])) };
  const seeded = { ...pages, [cfg.stateId]: state };
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/*", (r) => r.request().url().startsWith("http://sheet.test/") ? r.fulfill({ contentType: "text/html", body: html }) : r.abort());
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
          const m = input.new_str.match(/```json\n([\s\S]*?)\n```/);
          pages[input.page_id] = JSON.parse(m[1]);
          return { content: [], payload: { ok: true } };
        }
        throw { code: "not_in_manifest" };
      },
    };
    window.claude = { use: async (n) => (n === "mcp" ? mcp : null) };
  }, seeded);
  await page.goto("http://sheet.test/");
  await expect(page.locator("#syncText")).toContainText("Synced with Notion");
  return errors;
}

test("loads Bob from Notion with no page errors", async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator("#cname")).toHaveText("Bob Loblaw II");
  expect(errors).toEqual([]);
});

for (const play of fx("plays").plays) {
  test(`play "${play.name}" loads with no warnings`, async ({ page }) => {
    const errors = await open(page, assumedEffects(play));
    await page.locator(`.playchip[data-id="${play.id}"]`).click();
    await page.locator(`[data-act="play-load"][data-id="${play.id}"]`).click();
    await expect(page.locator("#plan")).not.toContainText("Nothing planned yet");
    const warns = await page.locator("#plan .warns .warn").allInnerTexts();
    expect(warns, warns.join("\n")).toEqual([]);
    await expect(page.locator("#plan")).not.toContainText("missing");
    expect(errors).toEqual([]);
  });
}

test("loading a play saves valid Live State back to Notion", async ({ page }) => {
  await open(page);
  const play = fx("plays").plays[0];
  await page.locator(`.playchip[data-id="${play.id}"]`).click();
  await page.locator(`[data-act="play-load"][data-id="${play.id}"]`).click();
  await expect(page.locator("#syncText")).toContainText("Saved to Notion", { timeout: 5000 });
  const writes = await page.evaluate(() => window.__writes);
  expect(writes.length).toBeGreaterThan(0);
  const w = writes.at(-1);
  expect(w.page_id).toBe(cfg.stateId);
  expect(w.command).toBe("replace_content");
  const st = JSON.parse(w.new_str.match(/```json\n([\s\S]*?)\n```/)[1]);
  expect(st.schema).toBe("toki-state/1");
  expect(st.plan.steps.map((s) => s.k)).toEqual(play.steps.map((s) => s.k));
});

test("no horizontal overflow at phone width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(0);
});
