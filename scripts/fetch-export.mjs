// Downloads the dnd_export file attached to a Characters row. Usage: node scripts/fetch-export.mjs <pageId> <out.json>
import { writeFileSync } from "node:fs";
import { makeClient } from "../src/notion/client.mjs";
const [pageId, out] = process.argv.slice(2);
const notion = makeClient();
const page = await notion.pages.retrieve({ page_id: pageId });
const files = page.properties.dnd_export.files;
if (!files.length) { console.error("No dnd_export file on this row."); process.exitCode = 1; }
else {
  const f = files[files.length - 1];
  const url = f.type === "file" ? f.file.url : f.external.url;
  const r = await fetch(url);
  if (!r.ok) throw new Error("download failed: " + r.status);
  writeFileSync(out, Buffer.from(await r.arrayBuffer()));
  console.log("saved", f.name, "->", out);
}
