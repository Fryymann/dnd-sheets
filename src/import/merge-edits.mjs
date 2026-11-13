// A friend's exported changes (sheet-edits/1) -> Character Build custom.overrides and Saved Plays. Pure.
// keys: the entry keys on the character's compiled sheet (what the friend's sheet showed).
// Plays are merged one by one against the build-time copy (basePlays hashes), and every decision is listed:
// added, changed, deleted, unchanged, or conflict (both sides changed: both are kept).
import { validate } from "../schema/validate.mjs";
import { playHash } from "./play-hash.mjs";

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
  const idxOf = (id) => list.findIndex((x) => x.id === id);
  const friend = new Map((edits.plays || []).map((p) => [p.id, p]));
  const base = edits.basePlays ? new Map(edits.basePlays.map((b) => [b.id, b.hash])) : null;
  const playDecisions = [];
  const decide = (p, decision, note) => playDecisions.push({ id: p.id, name: p.name, decision, note });

  for (const p of friend.values()) {
    const i = idxOf(p.id), mine = i >= 0 ? list[i] : null;
    if (!base) { // an export without build-time hashes: friend's copy wins, as before
      if (mine) list[i] = structuredClone(p); else list.push(structuredClone(p));
      decide(p, mine ? "changed" : "added", "No build-time copy in this file; the friend's version was used.");
      continue;
    }
    if (!base.has(p.id)) {
      if (mine && playHash(mine) !== playHash(p)) { list.push({ ...structuredClone(p), id: p.id + "-friend", name: p.name + " (friend's version)" }); decide(p, "conflict", "A different play already has this id; the friend's was added as a copy."); }
      else if (!mine) { list.push(structuredClone(p)); decide(p, "added"); }
      else decide(p, "unchanged");
      continue;
    }
    const was = base.get(p.id);
    if (playHash(p) === was) { decide(p, "unchanged"); continue; }
    if (!mine) { list.push(structuredClone(p)); decide(p, "conflict", "Deleted in Notion since the build, but the friend changed it; the friend's version was put back."); continue; }
    if (playHash(mine) === was) { list[i] = structuredClone(p); decide(p, "changed"); continue; }
    list.push({ ...structuredClone(p), id: p.id + "-friend", name: p.name + " (friend's version)" });
    decide(p, "conflict", "Changed in Notion and by the friend; both versions are kept.");
  }
  if (base) {
    for (const [id, was] of base) {
      if (friend.has(id)) continue;
      const i = idxOf(id);
      if (i < 0) continue;
      if (playHash(list[i]) === was) { decide(list[i], "deleted"); list.splice(i, 1); }
      else decide(list[i], "conflict", "Deleted by the friend, but changed in Notion since the build; kept.");
    }
  }
  const playIssues = [];
  for (const p of friend.values()) for (const s of p.steps || []) if (!/^(uni|sep|mnt):/.test(s.k) && !keys.has(s.k)) playIssues.push({ play: p.name, key: s.k });
  return { overrides, plays: { schema: "sheet-plays/1", plays: list }, applied, skipped, playDecisions, playIssues };
}
