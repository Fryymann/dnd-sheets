// A friend's exported changes (sheet-edits/1) -> Character Build custom.overrides and Saved Plays. Pure.
// keys: the entry keys on the character's compiled sheet (what the friend's sheet showed).
import { validate } from "../schema/validate.mjs";

export function planMerge(edits, build, plays, keys, slug) {
  const v = validate("sheet-edits/1", edits);
  if (!v.ok) throw new Error(`Not a valid sheet-edits/1 file:\n${v.errors.join("\n")}`);
  if (edits.slug !== slug) throw new Error(`This file is for "${edits.slug}", not "${slug}".`);
  const overrides = structuredClone((build.custom && build.custom.overrides) || {});
  // An entry renamed by an override's `key` is edited through that override.
  const aliasOf = Object.fromEntries(Object.entries(overrides).filter(([, o]) => o.key).map(([k, o]) => [o.key, k]));
  const applied = [], skipped = [];
  for (const [key, o] of Object.entries(edits.overrides)) {
    if (!keys.has(key)) { skipped.push({ key, reason: "no-such-entry" }); continue; }
    const target = aliasOf[key] || key;
    overrides[target] = { ...(overrides[target] || {}), ...o };
    applied.push(key);
  }
  const list = structuredClone((plays && plays.plays) || []);
  for (const p of edits.plays || []) {
    const i = list.findIndex((x) => x.id === p.id);
    if (i >= 0) list[i] = structuredClone(p); else list.push(structuredClone(p));
  }
  return { overrides, plays: { schema: "sheet-plays/1", plays: list }, applied, skipped };
}
