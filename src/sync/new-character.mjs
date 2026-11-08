// Sets up a new character: characters/<slug>.json plus the Live State and Saved Plays pages under the Characters row.
// Writes to Notion. The Character Build and Sheet Data pages are made later (by the importer and compile.mjs).
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { writeJson } from "../notion/pages.mjs";

const EMOJI = { "Live State": "💾", "Saved Plays": "🎬" };
// The sheet's normalizeState fills every other field from Sheet Data on first load.
const INITIAL = { "Live State": { schema: "sheet-state/1" }, "Saved Plays": { schema: "sheet-plays/1", plays: [] } };
const INTRO = {
  "Live State": "The sheet's auto-saved state (HP, spent slots, resources). Written by the sheet; don't edit by hand.",
  "Saved Plays": "Saved plays for the character sheet. Edited from the sheet; don't edit by hand.",
};

async function findChild(notion, parent, title) {
  let cursor;
  do {
    const r = await notion.blocks.children.list({ block_id: parent, start_cursor: cursor });
    const b = r.results.find((x) => x.type === "child_page" && x.child_page.title === title);
    if (b) return b.id;
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return null;
}

async function ensurePage(notion, parent, title) {
  const have = await findChild(notion, parent, title);
  if (have) return have;
  const page = await notion.pages.create({
    parent: { page_id: parent }, icon: { type: "emoji", emoji: EMOJI[title] },
    properties: { title: { title: [{ type: "text", text: { content: title } }] } },
  });
  await writeJson(notion, page.id, INITIAL[title], { intro: INTRO[title] });
  return page.id;
}

export async function createCharacter(notion, { slug, characterPageId, dir = "characters" }) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug || "")) throw new Error(`The slug must be lowercase letters, digits and dashes; got "${slug}".`);
  const file = join(dir, `${slug}.json`);
  if (existsSync(file)) throw new Error(`${file} already exists. Nothing was changed.`);
  const row = await notion.pages.retrieve({ page_id: characterPageId });
  const titleProp = Object.values(row.properties || {}).find((p) => p.type === "title");
  const name = titleProp ? titleProp.title.map((t) => t.plain_text ?? t.text.content).join("") : "";
  if (!name) throw new Error(`Characters row ${characterPageId} has no name.`);

  const state = await ensurePage(notion, characterPageId, "Live State");
  const plays = await ensurePage(notion, characterPageId, "Saved Plays");
  const config = { slug, name, title: `${name} Sheet`, mode: "live", modules: [], notion: { character: characterPageId, state, plays } };
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
  return { file, config };
}
