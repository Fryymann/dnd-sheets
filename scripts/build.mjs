// Builds one self-contained sheet per character: dist/<slug>.html
// Usage: node scripts/build.mjs [slug ...]   (no args = every characters/*.json)
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const engine = readFileSync(join(root, "src", "sheet.html"), "utf8");
const want = process.argv.slice(2);
const slugs = want.length ? want : readdirSync(join(root, "characters")).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5));

const escHtml = (s) => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
mkdirSync(join(root, "dist"), { recursive: true });

for (const slug of slugs) {
  const c = JSON.parse(readFileSync(join(root, "characters", slug + ".json"), "utf8"));
  if (c.slug !== slug) throw new Error(`${slug}.json has slug "${c.slug}"`);
  for (const k of ["buildId", "stateId", "playsId", "rulesId"]) {
    if (!/^[0-9a-f]{32}$/.test(c.notion?.[k] || "")) throw new Error(`${slug}: notion.${k} must be a 32-char page id`);
  }
  const config = { slug, ...c.notion };
  const out = engine
    .replace("{{TITLE}}", escHtml(c.title || c.name + " Sheet"))
    .replace("{{NAME}}", escHtml(c.name))
    .replace("/*@CONFIG*/{}/*CONFIG@*/", "/*@CONFIG*/" + JSON.stringify(config) + "/*CONFIG@*/");
  if (/\{\{[A-Z]+\}\}/.test(out)) throw new Error(`${slug}: unreplaced placeholder`);
  const file = join(root, "dist", slug + ".html");
  writeFileSync(file, out);
  console.log(`built dist/${slug}.html (${(out.length / 1024).toFixed(1)} KB)`);
}
