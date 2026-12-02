// Records the numbers each sheet shows, by loading its page in a browser and asking the engine.
// Usage: node scripts/sheet-numbers.mjs <sheetDataDir> <outDir>
//   <sheetDataDir>/<slug>.json  Sheet Data per slug (bob, toki, bjorn, dyp), e.g. from scripts/parity-baseline.mjs
//   <outDir>/<slug>.json        saves, skills (all 18), initiative, AC, spell DC and attack, ability mods
// Builds the page from the current src/sheet.html, so run it before and after a change to the engine and diff.
// Needs Chrome (set PW_CHANNEL to use another channel). Nothing is written to Notion.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { buildPage } from "./build.mjs";

const [dataDir, outDir] = process.argv.slice(2);
if (!dataDir || !outDir) throw new Error("usage: node scripts/sheet-numbers.mjs <sheetDataDir> <outDir>");
mkdirSync(outDir, { recursive: true });
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const SLUGS = ["bob", "toki", "bjorn", "dyp"];

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
for (const slug of SLUGS) {
  const character = json(`characters/${slug}.json`);
  const ids = { sheetData: `sd-${slug}`, state: `st-${slug}`, plays: `pl-${slug}` };
  let html = buildPage({ ...character, notion: { ...character.notion, ...ids } }, { mode: "live" });
  // The engine lives in closures, so expose its derived numbers on window just before it starts (this copy of the page only).
  const hook = ["  loadData(false);", "})();"].join("\n");
  const at = html.lastIndexOf(hook);
  if (at < 0) throw new Error("sheet.html no longer ends with loadData(false); update scripts/sheet-numbers.mjs");
  const expose = "  window.__E = { get B() { return B; }, M, SKILLS, saveBonus, skillBonus, initBonus, acTotal, spellDC, spellAtk };";
  html = html.slice(0, at) + expose + "\n" + html.slice(at);
  // Bob and Toki have saved state fixtures; the others start from the sheet's own defaults.
  const stateFile = `tests/fixtures/${slug}/state.json`, playsFile = `tests/fixtures/${slug}/plays.json`;
  const pages = {
    [ids.sheetData]: json(join(dataDir, slug + ".json")),
    [ids.state]: existsSync(stateFile) ? { ...json(stateFile), plan: { steps: [] } } : { schema: "sheet-state/1" },
    [ids.plays]: existsSync(playsFile) ? json(playsFile) : { schema: "sheet-plays/1", plays: [] },
  };
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/*", (r) => (r.request().url().startsWith("http://sheet.test/") ? r.fulfill({ contentType: "text/html; charset=utf-8", body: html }) : r.abort()));
  await page.addInitScript((pages) => {
    const fenced = (o) => ({ content: [], payload: { text: "Page\n```json\n" + JSON.stringify(o, null, 1) + "\n```\n" } });
    window.claude = { use: async (n) => (n !== "mcp" ? null : { async callTool(server, tool, input) {
      if (server !== "Notion") throw { code: "server_not_connected" };
      if (tool === "notion-fetch") { if (!(input.id in pages)) throw { code: "tool_error", message: "unknown page " + input.id }; return fenced(pages[input.id]); }
      if (tool === "notion-update-page") return { content: [], payload: { ok: true } };
      throw { code: "not_in_manifest" };
    } }) };
  }, pages);
  await page.goto("http://sheet.test/");
  await page.locator("#syncText").filter({ hasText: "Synced with Notion" }).waitFor({ timeout: 15000 });
  const numbers = await page.evaluate(() => {
    const { B, M, SKILLS, saveBonus, skillBonus, initBonus, acTotal, spellDC, spellAtk } = window.__E;
    const abilities = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];
    const hasCaster = !!(B.spellcasting && B.spellcasting.ability);
    return {
      name: B.name || null,
      mods: Object.fromEntries(abilities.map((a) => [a, M(a)])),
      saves: Object.fromEntries(abilities.map((a) => [a, saveBonus(a)])),
      skills: Object.fromEntries(SKILLS.map(([n, a]) => [n, skillBonus(n, a)])),
      initiative: initBonus(),
      ac: acTotal(),
      spell: hasCaster ? { ability: B.spellcasting.ability, dc: spellDC(), attack: spellAtk() } : null,
    };
  });
  if (errors.length) throw new Error(`${slug}: page errors: ${errors.join("; ")}`);
  writeFileSync(join(outDir, slug + ".json"), JSON.stringify(numbers, null, 1) + "\n");
  console.log(`${slug}: ${Object.keys(numbers.skills).length} skills, AC ${numbers.ac}, init ${numbers.initiative}${numbers.spell ? `, DC ${numbers.spell.dc}, atk ${numbers.spell.attack}` : ""}`);
  await page.close();
}
await browser.close();
