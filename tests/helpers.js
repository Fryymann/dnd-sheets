// Shared Playwright setup: build a sheet and serve it with Notion mocked from tests/fixtures/<slug>/.
import { expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { buildPage } from "../scripts/build.mjs";

export const json = (p) => JSON.parse(readFileSync(p, "utf8"));

export function setupFor(slug, overrides = {}) {
  const character = json(`characters/${slug}.json`);
  const ids = { sheetData: `sd-${slug}`, state: `st-${slug}`, plays: `pl-${slug}` };
  const html = buildPage({ ...character, notion: { ...character.notion, ...ids } }, { mode: "live" });
  const pages = { [ids.sheetData]: json(`tests/fixtures/${slug}/sheet-data.json`), [ids.state]: json(`tests/fixtures/${slug}/state.json`), [ids.plays]: json(`tests/fixtures/${slug}/plays.json`) };
  if (overrides.sheetData) pages[ids.sheetData] = overrides.sheetData;
  if (overrides.state) pages[ids.state] = overrides.state;
  return { character, ids, html, pages };
}

export async function serve(page, html, pages) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/*", (r) => (r.request().url().startsWith("http://sheet.test/") ? r.fulfill({ contentType: "text/html; charset=utf-8", body: html }) : r.abort()));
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
  return errors;
}

export async function openLive(page, slug, overrides = {}) {
  const { html, pages } = setupFor(slug, overrides);
  const errors = await serve(page, html, pages);
  await expect(page.locator("#syncText")).toContainText("Synced with Notion");
  return errors;
}

// The last state the sheet saved to Notion.
export async function lastSavedState(page, slug) {
  await expect(page.locator("#syncText")).toContainText("Saved to Notion", { timeout: 5000 });
  const w = (await page.evaluate(() => window.__writes)).filter((x) => x.page_id === `st-${slug}`).at(-1);
  return JSON.parse(w.new_str.match(/```json\n([\s\S]*?)\n```/)[1]);
}
