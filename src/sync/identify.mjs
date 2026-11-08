// Decides which Characters row a D&D Beyond export belongs to.
// The DDB character ID is authoritative. A name match is only a suggestion
// for a person to review, because names are not unique.
import { normName } from "./names.mjs";

const DDB_CHARACTER_URL = /^https?:\/\/(?:www\.)?dndbeyond\.com\/characters\/(\d+)(?:[/?#]|$)/i;

export function ddbIdFromUrl(url) {
  if (typeof url !== "string") return null;
  const match = DDB_CHARACTER_URL.exec(url.trim());
  return match ? Number(match[1]) : null;
}

// A name is compared by its whole normalised form and its first word.
function nameKeys(name) {
  const text = String(name ?? "").trim();
  if (!text) return new Set();
  const keys = new Set([normName(text), normName(text.split(/\s+/)[0])]);
  keys.delete("");
  return keys;
}

function sharesKey(a, b) {
  for (const key of a) if (b.has(key)) return true;
  return false;
}

export function identifyCharacter(envelope, characterRows) {
  const exportId = Number(envelope?.characterId);
  const hasId = Number.isFinite(exportId);
  const exportName = envelope?.character?.name ?? null;

  const rowsWithId = characterRows.map((row) => ({ ...row, ddbId: ddbIdFromUrl(row.ddbUrl) }));

  if (hasId) {
    const sameCharacter = rowsWithId.filter((row) => row.ddbId === exportId);
    if (sameCharacter.length > 1) {
      const [a, b] = sameCharacter;
      throw new Error(
        `Duplicate character rows for DDB character ${exportId}: "${a.name}" (${a.pageId}) and "${b.name}" (${b.pageId}). Merge them before syncing.`,
      );
    }
    if (sameCharacter.length === 1) {
      const [row] = sameCharacter;
      return { match: "id", pageId: row.pageId, name: row.name, candidates: [] };
    }
  }

  // Only rows not already linked to a different DDB character can be this export.
  const exportKeys = nameKeys(exportName);
  const candidates = rowsWithId
    .filter((row) => row.ddbId === null && sharesKey(exportKeys, nameKeys(row.name)))
    .map((row) => ({ pageId: row.pageId, name: row.name }));

  if (candidates.length > 0) {
    return { match: "name", pageId: null, name: exportName, candidates };
  }
  return { match: "none", pageId: null, name: exportName, candidates: [] };
}
