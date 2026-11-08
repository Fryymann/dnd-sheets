// characters/<slug>.json: small writes the scripts make to a character's config.
import { readFileSync, writeFileSync } from "node:fs";

/**
 * Sets config.notion[field] = id when the config does not have it yet, rewriting the file as 2-space JSON with
 * every other field kept in its order. Returns true when the file was written.
 */
export function setNotionId(path, field, id) {
  const config = JSON.parse(readFileSync(path, "utf8"));
  if (!id || (config.notion && config.notion[field])) return false;
  config.notion = { ...(config.notion || {}), [field]: id };
  writeFileSync(path, JSON.stringify(config, null, 2) + "\n");
  return true;
}
