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
  // Every line of the Spells tab (attack/DC header, each spell's time, range, hit/DC, notes), sorted so spell
  // order doesn't matter.
  out.spellcasting = (await text(".panel")).split("\n").map((l) => l.trim()).filter(Boolean).sort().join("\n");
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
    //   {remove: "text"}      drop this text on both sides
    //   {pattern: "regex"}    drop matches on both sides
    //   {newLines: [[...]]}   drop lines on the new side that contain all of these strings and aren't on the prototype side
    const norm = (k, v, other) => (allow[k] || []).reduce((t, x) => {
      if (x.remove) return t.split(x.remove).join("");
      if (x.pattern) return t.replace(new RegExp(x.pattern, "g"), "");
      if (x.newLines && other !== undefined) {
        // Counted, not a set: a new line can be word-for-word the same as an existing one (Haste and Mage Hand).
        const left = {};
        other.split("\n").forEach((l) => { left[l] = (left[l] || 0) + 1; });
        return t.split("\n").filter((l) => {
          if (left[l] > 0) { left[l]--; return true; }
          return !x.newLines.some((parts) => parts.every((p) => l.includes(p)));
        }).join("\n");
      }
      return t;
    }, v);
    const sorted = (t) => (t.includes("\n") ? t.split("\n").sort().join("\n") : t);
    const diffs = Object.keys(a).filter((k) => sorted(norm(k, norm(k, a[k], b[k]))) !== sorted(norm(k, b[k])));
    const counts = (t) => t.split("\n").reduce((m, l) => ((m[l] = (m[l] || 0) + 1), m), {});
    const report = diffs.map((k) => {
      const ca = counts(norm(k, norm(k, a[k], b[k]))), cb = counts(norm(k, b[k]));
      const lines = [...new Set([...Object.keys(ca), ...Object.keys(cb)])].filter((l) => ca[l] !== cb[l]).map((l) => `  ${JSON.stringify(l)}: new ${ca[l] || 0}, prototype ${cb[l] || 0}`);
      return `--- ${k} (after allowed differences)\n${lines.join("\n")}`;
    }).join("\n");
    expect(diffs, report).toEqual([]);
  });
}
