// Import a DDB export into Notion. Usage: node scripts/import.mjs <slug> <export.json> [--dry-run]
// This is the unguided path: it never updates a shared row whose definition changed. scripts/sync-apply.mjs is the guided path.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { makeClient } from "../src/notion/client.mjs";
import { importCharacter } from "../src/import/import.mjs";

const [slug, file] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const dryRun = process.argv.includes("--dry-run");
if (!slug || !file) { console.error("Usage: node scripts/import.mjs <slug> <export.json> [--dry-run]\n(sync-apply.mjs is the guided path: it asks about near matches and changed shared rows.)"); process.exitCode = 2; }
else {
  const character = JSON.parse(readFileSync(`characters/${slug}.json`, "utf8"));
  const ids = JSON.parse(readFileSync("notion-ids.json", "utf8"));
  const envelope = JSON.parse(readFileSync(file, "utf8"));
  const r = await importCharacter(makeClient(), { character, envelope, ids, dryRun });
  const lines = [
    `# Import: ${slug} from ${file.split(/[\/]/).pop()}${dryRun ? " (dry run)" : ""}`, "",
    `Exported ${envelope.exportedAt}; imported ${new Date().toISOString()}. Character Build page: ${r.buildPageId}`, "",
    "| Database | Created | Updated | Unchanged |", "| --- | --- | --- | --- |",
    ...Object.keys(r.created).map((db) => `| ${db} | ${r.created[db]} | ${r.updated[db]} | ${r.unchanged[db]} |`), "",
    "## Shared rows with changed definitions (not updated)", "",
    ...(r.pendingChanged.length ? r.pendingChanged.map((x) => `- ${x.db}: ${x.name} (\`${x.ddbKey}\`)`) : ["- none"]), "",
    "## Export checks", "", ...(r.checks.length ? r.checks.map((c) => `- **${c.code}** (${c.field}): ${c.note}`) : ["- none"]), "",
    "## Orphaned overrides and play steps", "", ...(r.orphans.length ? r.orphans.map((k) => `- \`${k}\``) : ["- none"]), "",
  ];
  console.log(lines.join("\n"));
  if (!dryRun) {
    mkdirSync("docs/imports", { recursive: true });
    writeFileSync(`docs/imports/${new Date().toISOString().slice(0, 10)}-${slug}.md`, lines.join("\n"));
  }
}
