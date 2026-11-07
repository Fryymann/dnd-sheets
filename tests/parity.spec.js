// Parity: the sheet built from the new pipeline (DDB import + migration + compile) shows the same numbers as the
// sheet built from the prototype's hand-checked Build Data. Both render with the same engine, so any difference
// comes from the data. Known, explained differences are listed in tests/fixtures/<slug>/parity-allow.json.
import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";
import { json, setupFor, serve } from "./helpers.js";
import { sheetDataFromPrototype } from "../src/compile/from-prototype.mjs";

const extrasFor = (slug) => (existsSync(`tests/fixtures/${slug}/extras.json`) ? json(`tests/fixtures/${slug}/extras.json`) : null);

async function numbers(page, slug, sheetData) {
  const state = { ...json(`tests/fixtures/${slug}/state.json`), plan: { steps: [] } };
  const { html, pages } = setupFor(slug, { sheetData, state });
  await serve(page, html, pages);
  await expect(page.locator("#syncText")).toContainText("Synced with Notion");
  const text = (sel) => page.locator(sel).first().innerText();
  const out = {
    abilities: await text(".strip"),
    vitals: (await text("#vitals")).replace(/Temp\s*\S+/, ""),
    saves: await text(".saves"),
    skills: await text(".skillbox"),
  };
  await page.locator('[data-act="tab"][data-tab="actions"]').click();
  out.attacks = await text(".panel table.grid");
  await page.locator('[data-act="tab"][data-tab="spells"]').click();
  out.spellcasting = (await text(".panel")).split("\n").filter((l) => /DC|attack|slot/i.test(l)).slice(0, 6).join("\n");
  return out;
}

for (const slug of ["toki", "bob"]) {
  test(`${slug}: the new pipeline shows the prototype's numbers`, async ({ browser }) => {
    const character = json(`characters/${slug}.json`);
    const reference = sheetDataFromPrototype(json(`tests/fixtures/${slug}/build.json`), { character, extras: extrasFor(slug), now: new Date("2026-11-07T12:00:00Z") });
    const a = await numbers(await browser.newPage(), slug, json(`tests/fixtures/${slug}/sheet-data.json`));
    const b = await numbers(await browser.newPage(), slug, reference);
    const allow = existsSync(`tests/fixtures/${slug}/parity-allow.json`) ? json(`tests/fixtures/${slug}/parity-allow.json`) : {};
    // Each allowed difference removes one documented token from both sides; everything else must match.
    const norm = (k, v) => (allow[k] || []).reduce((t, x) => t.split(x.remove).join(""), v);
    const diffs = Object.keys(a).filter((k) => norm(k, a[k]) !== norm(k, b[k]));
    const report = diffs.map((k) => `--- ${k}\nnew:       ${a[k].replace(/\n/g, " | ")}\nprototype: ${b[k].replace(/\n/g, " | ")}`).join("\n");
    expect(diffs, report).toEqual([]);
  });
}
