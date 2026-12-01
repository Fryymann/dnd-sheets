// Entry keys: "<prefix>:<slug>". Saved Plays and Live State refer to entries by key, so these must not change.
export const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
export const entryKey = (prefix, name) => `${prefix}:${slug(name)}`;

export const alwaysResolves = (k) => /^(uni|sep|mnt):/.test(k);
