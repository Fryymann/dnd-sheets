// Deep diff of two directories of per-character JSON (Sheet Data or sheet numbers): prints `path: before -> after`.
// Usage: node scripts/diff-sheetdata.mjs <beforeDir> <afterDir> [--ignore compiledAt,...]
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const [before, after] = process.argv.slice(2);
const ignore = new Set((process.argv.find((a, i, all) => all[i - 1] === "--ignore") || "compiledAt").split(","));
const show = (v) => (v === undefined ? "(absent)" : JSON.stringify(v));

function walk(a, b, path, out) {
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  const bothObj = a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b);
  if (!bothObj) { out.push(`${path}: ${show(a)} -> ${show(b)}`); return; }
  if (Array.isArray(a)) {
    // arrays of keyed entries diff by key; others by index
    const keyed = a.every((x) => x && x.key) && b.every((x) => x && x.key);
    if (keyed) {
      const am = new Map(a.map((x) => [x.key, x])), bm = new Map(b.map((x) => [x.key, x]));
      for (const k of new Set([...am.keys(), ...bm.keys()])) walk(am.get(k), bm.get(k), `${path}[${k}]`, out);
    } else for (let i = 0; i < Math.max(a.length, b.length); i++) walk(a[i], b[i], `${path}[${i}]`, out);
    return;
  }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!ignore.has(k)) walk(a[k], b[k], path ? `${path}.${k}` : k, out);
}

let total = 0;
for (const f of readdirSync(before).filter((n) => n.endsWith(".json")).sort()) {
  if (!existsSync(join(after, f))) { console.log(`${f}: missing in ${after}`); continue; }
  const out = [];
  walk(JSON.parse(readFileSync(join(before, f), "utf8")), JSON.parse(readFileSync(join(after, f), "utf8")), "", out);
  console.log(`\n## ${f.replace(".json", "")}: ${out.length} difference${out.length === 1 ? "" : "s"}`);
  for (const line of out) console.log(line);
  total += out.length;
}
console.log(`\ntotal: ${total}`);
