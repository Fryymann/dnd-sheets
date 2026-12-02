// Builds one self-contained page per character: the engine (src/sheet.html) + a store + the character's config.
//   live:       NotionStore; reads Sheet Data, Live State and Saved Plays from Notion (page ids in characters/<slug>.json)
//   standalone: LocalStore; Sheet Data and starting plays are embedded, state stays in the browser
// Usage: node scripts/build.mjs [slug ...]        (no slugs = every characters/*.json, each in its own mode)
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// JSON that is safe inside a <script> element.
const BS = String.fromCharCode(92), LS = String.fromCharCode(0x2028), PS = String.fromCharCode(0x2029);
const scriptJson = (v) => JSON.stringify(v).split("<").join(BS + "u003c").split(LS).join(BS + "u2028").split(PS).join(BS + "u2029");

// dnd-core's math module (no imports), wrapped so only DndMath enters the page: the engine is a classic script and its
// own names (acTotal, spellDC...) must not collide with the module's.
export function inlineMath() {
  const src = readFileSync(join(root, "node_modules/dnd-core/src/math.mjs"), "utf8");
  const names = [...src.matchAll(/^export (?:function|const) ([A-Za-z0-9_]+)/gm)].map((m) => m[1]);
  if (!names.length) throw new Error("dnd-core math module exports nothing");
  const exported = (src.match(/^export /gm) || []).length;
  if (exported !== names.length) throw new Error("dnd-core math module has an export form the inliner does not read (only `export function` and `export const`)");
  const body = src.replace(/^export /gm, "");
  return `<script>
const DndMath = (() => {
${body}
return { ${names.join(", ")} };
})();
</script>`;
}

export function buildPage(character, { mode = character.mode || "live", sheetData = null, plays = null } = {}) {
  const n = character.notion || {};
  if (mode === "live") for (const k of ["character", "state", "plays"]) if (!n[k]) throw new Error(`${character.slug}: notion.${k} is required for a live sheet`);
  if (mode === "standalone" && !sheetData) throw new Error(`${character.slug}: a standalone sheet needs its Sheet Data embedded`);
  const config = { slug: character.slug, name: character.name, mode, modules: character.modules || [], notion: { character: n.character || null, sheetData: n.sheetData || null, state: n.state || null, plays: n.plays || null } };
  const store = read(mode === "live" ? "src/stores/notion-store.js" : "src/stores/local-store.js");
  const modules = (character.modules || []).map((id) => {
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`${character.slug}: bad module id "${id}"`);
    return read(`src/modules/${id}.js`);
  }).join("");
  const head = `<script>window.SHEET_CONFIG = ${scriptJson(config)};` +
    (mode === "standalone" ? `\nwindow.SHEET_DATA = ${scriptJson(sheetData)};\nwindow.SHEET_PLAYS = ${scriptJson(plays || { schema: "sheet-plays/1", plays: [] })};` : "") +
    `</script>\n<script>\n${store}</script>\n<script>\n${read("src/modules/registry.js")}${modules}</script>`;
  const out = read("src/sheet.html")
    .replace("{{TITLE}}", escHtml(character.title || character.name + " Sheet"))
    .replace("{{NAME}}", escHtml(character.name))
    .replace("<!--@STORE-->", () => head)
    .replace("<!--@MATH-->", () => inlineMath())
    .replace("/*@CONFIG*/{}/*CONFIG@*/", () => "/*@CONFIG*/" + scriptJson(config) + "/*CONFIG@*/");
  if (/\{\{[A-Z]+\}\}|<!--@STORE-->|<!--@MATH-->/.test(out)) throw new Error(`${character.slug}: unreplaced placeholder`);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const want = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const slugs = want.length ? want : readdirSync(join(root, "characters")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
  mkdirSync(join(root, "dist"), { recursive: true });
  for (const slug of slugs) {
    const c = JSON.parse(read(`characters/${slug}.json`));
    if (c.slug !== slug) throw new Error(`${slug}.json has slug "${c.slug}"`);
    if ((c.mode || "live") !== "live") { console.log(`skipped ${slug}: standalone builds come from scripts/build-standalone.mjs`); continue; }
    if (!(c.notion || {}).sheetData) console.warn(`warning: ${slug} has no notion.sheetData yet; the sheet will say so until you compile and rebuild.`);
    const html = buildPage(c);
    writeFileSync(join(root, "dist", slug + ".html"), html);
    console.log(`built dist/${slug}.html (${(html.length / 1024).toFixed(1)} KB)`);
  }
}
