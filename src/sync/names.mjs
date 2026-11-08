// Normalised names for comparing game-data rows (near-duplicate detection).
// Order matters: a leading "<n>: " and trailing tags are removed before
// punctuation is collapsed, so the tags are still recognisable.
export function normName(name) {
  return String(name)
    .toLowerCase()
    .trim()
    .replace(/^\d+:\s*/, "")
    .replace(/\s*\([^()]*\)\s*$/, "")
    .replace(/\s+-\s+[^-]*$/, "")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
