// Sets up a new character: characters/<slug>.json and the Live State and Saved Plays pages. WRITES to Notion.
// Usage: node scripts/new-character.mjs <slug> <characterPageId>
import { makeClient } from "../src/notion/client.mjs";
import { createCharacter } from "../src/sync/new-character.mjs";

const [slug, characterPageId] = process.argv.slice(2);
if (!slug || !characterPageId) {
  console.error("Usage: node scripts/new-character.mjs <slug> <characterPageId>");
  process.exit(2);
}
try {
  const { file, config } = await createCharacter(makeClient(), { slug, characterPageId });
  console.log(`Wrote ${file} for "${config.name}". Next: node scripts/sync-apply.mjs ${slug} <export.json> <decisions.json>, then node scripts/compile.mjs ${slug}.`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
