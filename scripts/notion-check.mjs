// Confirms the dnd-sheets integration can see the D&D area. Usage: node scripts/notion-check.mjs
import { makeClient } from "../src/notion/client.mjs";

const DND_PAGE = "e169cacb8abe470b88906f1325cd63bb";
const CHARACTERS_DS = "2e4fe8ec-ae8f-805f-b4f6-000b1148ad99";
const notion = makeClient();
const plain = (rt) => (rt || []).map((t) => t.plain_text).join("");

async function check(name, fn) {
  try {
    console.log(await fn());
  } catch (e) {
    if (e.status === 401 || e.status === 404 || e.code === "object_not_found" || e.code === "unauthorized") {
      console.error(`The dnd-sheets integration can't see ${name}. Add it under ··· → Connections on the D&D page.`);
      process.exit(1);
    }
    throw e;
  }
}

await check("the D&D page", async () => {
  const p = await notion.pages.retrieve({ page_id: DND_PAGE });
  const t = Object.values(p.properties).find((x) => x.type === "title");
  return plain(t && t.title);
});
await check("D&D Characters", async () => plain((await notion.dataSources.retrieve({ data_source_id: CHARACTERS_DS })).title));
