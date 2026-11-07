// Test helper: game-data rows as the compiler receives them, built from a parsed export plus migration defaults.
export function rowsFrom(definitions, defaults = {}) {
  const rows = {};
  for (const [db, defs] of Object.entries(definitions)) {
    for (const d of defs) {
      const dd = defaults[d.ddbKey] || {};
      rows[d.ddbKey] = { db, ddbKey: d.ddbKey, name: d.name, legacy: d.legacy, raw: d.raw,
        defaultTiming: dd.timing || null, defaultIntent: dd.intent || [], sheetDefaults: dd.sheetDefaults || {} };
    }
  }
  return rows;
}
