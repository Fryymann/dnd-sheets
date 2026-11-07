// One-off: can a ~150 KB JSON block round-trip through the API? Usage: node scripts/probe-size.mjs [--trash <pageId>]
import { makeClient } from "../src/notion/client.mjs";
import { readJson, writeJson } from "../src/notion/pages.mjs";

const notion = makeClient();
const i = process.argv.indexOf("--trash");
if (i > 0) {
  await notion.pages.update({ page_id: process.argv[i + 1], in_trash: true });
  console.log("trashed");
} else {
  await probe();
}

async function probe() {
const page = await notion.pages.create({
  parent: { page_id: "e169cacb8abe470b88906f1325cd63bb" },
  properties: { title: { title: [{ text: { content: "dnd-sheets size probe (safe to delete)" } }] } },
});
const value = { texts: Array.from({ length: 1500 }, (_, k) => `entry ${k}: ` + "lorem ipsum dolor sit amet ".repeat(3)), end: "END-MARKER" };
await writeJson(notion, page.id, value, { intro: "Size probe for dnd-sheets. Safe to delete." });
const back = await readJson(notion, page.id);
console.log("chars:", JSON.stringify(value, null, 1).length, "api-roundtrip:", JSON.stringify(back) === JSON.stringify(value) ? "ok" : "MISMATCH");
console.log("page:", page.id);
}
