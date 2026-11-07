// Entry keys: "<prefix>:<slug>". Saved Plays and Live State refer to entries by key, so these must not change.
export const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
export const entryKey = (prefix, name) => `${prefix}:${slug(name)}`;

// Every key a compiled sheet can contain for this build. `nameOf(ddbKey)` returns a definition's name,
// `isWeapon(ddbKey)` whether an item is a weapon. Keys that always resolve: uni:*, sep:*.
export function buildEntryKeys(ddb, custom, { nameOf, isWeapon }) {
  const keys = new Set();
  for (const s of ddb.spells || []) keys.add(entryKey("spell", nameOf(s.key)));
  for (const i of ddb.items || []) {
    keys.add(entryKey("item", i.customName || nameOf(i.key)));
    if (isWeapon(i.key)) keys.add(entryKey("atk", i.customName || nameOf(i.key)));
  }
  for (const f of [...(ddb.features || []), ...(ddb.feats || [])]) {
    keys.add(entryKey("feat", nameOf(f.key)));
    keys.add(entryKey("act", nameOf(f.key)));
  }
  for (const a of ddb.actions || []) keys.add(entryKey("act", a.name));
  for (const e of (custom && custom.extraEntries) || []) keys.add(e.key || entryKey(e.prefix || "act", e.name));
  return keys;
}
export const alwaysResolves = (k) => /^(uni|sep):/.test(k);
