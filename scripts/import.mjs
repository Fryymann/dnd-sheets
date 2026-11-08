// Import a DDB export into Notion. Usage: node scripts/import.mjs <slug> <export.json> [--dry-run]
// This is the unguided path: it never updates a shared row whose definition changed. scripts/sync-apply.mjs is the guided path.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { makeClient } from "../src/notion/client.mjs";
import { importCharacter } from "../src/import/import.mjs";
import { formatImportReport } from "../src/import/report.mjs";

const [slug, file] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const dryRun = process.argv.includes("--dry-run");
if (!slug || !file) { console.error("Usage: node scripts/import.mjs <slug> <export.json> [--dry-run]\n(sync-apply.mjs is the guided path: it asks about near matches and changed shared rows.)"); process.exitCode = 2; }
else {
  const character = JSON.parse(readFileSync(`characters/${slug}.json`, "utf8"));
  const ids = JSON.parse(readFileSync("notion-ids.json", "utf8"));
  const envelope = JSON.parse(readFileSync(file, "utf8"));
  const now = new Date();
  const r = await importCharacter(makeClient(), { character, envelope, ids, dryRun, now });
  const text = formatImportReport({ slug, file, envelope, r, dryRun, now });
  console.log(text);
  if (!dryRun) {
    mkdirSync("docs/imports", { recursive: true });
    writeFileSync(`docs/imports/${now.toISOString().slice(0, 10)}-${slug}.md`, text);
  }
}
