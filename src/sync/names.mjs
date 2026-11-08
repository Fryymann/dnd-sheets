// Normalised names for comparing game-data rows (near-duplicate detection).
// Order matters: a leading "<n>: " and trailing tags are removed before
// punctuation is collapsed, so the tags are still recognisable.

// A trailing "(...)" is dropped only when it looks like a source tag: an abbreviation with no spaces and at least
// two capitals (TCoE, PHB, SCAG, XGtE, MToF), a year, or "legacy". Others name a variant and must stay:
// "Spell Scroll (Level 3)", "Wild Shape (Beast)".
const isSourceTag = (t) => (!/\s/.test(t) && (t.match(/[A-Z]/g) || []).length >= 2) || /^\d{4}$/.test(t) || /^legacy$/i.test(t);

export function normName(name) {
  let s = String(name).trim();
  const tag = /\s*\(([^()]*)\)\s*$/.exec(s);
  if (tag && isSourceTag(tag[1].trim())) s = s.slice(0, tag.index);
  return s
    .toLowerCase()
    .trim()
    .replace(/^\d+:\s*/, "")
    .replace(/\s+-\s+[^-]*$/, "")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
