// Spell attack and save DC bonuses from Sheet Data (items such as an Arcane Grimoire), and compiled defenses,
// on Bob's fixture with a Sheet Data override. Nothing here touches Notion.
import { test, expect } from "@playwright/test";
import { json, openLive } from "./helpers.js";

const bobState = () => ({ ...json("tests/fixtures/bob/state.json"), plan: { steps: [], vsDragon: false, from: null } });
const open = (page, sheetData) => openLive(page, "bob", { sheetData, state: bobState() });
const spellsTab = (page) => page.locator('[data-act="tab"][data-tab="spells"]').click();
const headNumber = async (page, label) => {
  const text = await page.locator(".spellhead .mini", { hasText: label }).innerText();
  return parseInt(text.replace(label, "").replace(/[^\d+-]/g, ""), 10);
};

test("spellcasting: attackBonus and dcBonus raise the Spell Attack and Save DC shown", async ({ page }) => {
  await open(page, json("tests/fixtures/bob/sheet-data.json"));
  await spellsTab(page);
  const atk = await headNumber(page, "Spell Attack"), dc = await headNumber(page, "Save DC");

  const sd = json("tests/fixtures/bob/sheet-data.json");
  sd.spellcasting.attackBonus = 2;
  sd.spellcasting.dcBonus = 1;
  const errors = await open(page, sd);
  await spellsTab(page);
  expect(await headNumber(page, "Spell Attack")).toBe(atk + 2);
  expect(await headNumber(page, "Save DC")).toBe(dc + 1);
  expect(errors).toEqual([]);
});

test("defenses: a compiled resistance shows as a chip", async ({ page }) => {
  const sd = json("tests/fixtures/bob/sheet-data.json");
  sd.defenses = { immunities: [], resistances: ["Poison"] };
  const errors = await open(page, sd);
  await expect(page.locator(".defs .chip", { hasText: "Poison resist" })).toHaveCount(1);
  expect(errors).toEqual([]);
});

// A spell's DC comes from its own casting class only when the character has more than one; one class keeps the
// sheet-wide numbers, so a fix on spellcasting.dcBonus still reaches every spell.
const faerieFire = async (page, sd) => {
  const errors = await open(page, sd);
  await spellsTab(page);
  const text = await page.locator("body").innerText();
  return { errors, text };
};
test("spellcasting: a multiclass caster's spell uses its own class's ability and DC bonus", async ({ page }) => {
  const sd = json("tests/fixtures/bob/sheet-data.json");
  sd.spellcasting.casters = [
    { class: "Artificer", kind: "classList", preparedMax: 4, ability: "INT" },
    { class: "Cleric", kind: "classList", preparedMax: 3, ability: "WIS", dcBonus: 1 },
  ];
  sd.entries.find((e) => e.key === "spell:faerie-fire").src = "Cleric";
  const { errors, text } = await faerieFire(page, sd);
  expect(text).toContain("DEX " + (8 + sd.prof + 0 + 1)); // WIS 11: modifier 0
  expect(errors).toEqual([]);
});
test("spellcasting: with one casting class a dcBonus fix still reaches class spells", async ({ page }) => {
  const sd = json("tests/fixtures/bob/sheet-data.json");
  sd.spellcasting.casters = [{ class: "Artificer", kind: "classList", preparedMax: 4, ability: "INT", dcBonus: 1 }];
  sd.spellcasting.dcBonus = 2; // a hand fix
  sd.entries.find((e) => e.key === "spell:faerie-fire").src = "Artificer";
  const { errors, text } = await faerieFire(page, sd);
  expect(text).toContain("DEX " + (8 + sd.prof + 4 + 2));
  expect(errors).toEqual([]);
});
