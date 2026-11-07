// Validates the repo's JSON shapes against schema/*.json (JSON Schema 2020-12).
import Ajv2020 from "ajv/dist/2020.js";
import { readFileSync } from "node:fs";

const FILES = { "sheet-data/1": "sheet-data-1", "character-build/1": "character-build-1", "sheet-state/1": "sheet-state-1", "sheet-plays/1": "sheet-plays-1", "sheet-edits/1": "sheet-edits-1" };
const ajv = new Ajv2020({ allErrors: true, strict: false });
const compiled = {};

export function validate(schemaId, value) {
  if (!FILES[schemaId]) throw new Error(`Unknown schema "${schemaId}".`);
  compiled[schemaId] ||= ajv.compile(JSON.parse(readFileSync(new URL(`../../schema/${FILES[schemaId]}.json`, import.meta.url), "utf8")));
  const fn = compiled[schemaId];
  if (fn(value)) return { ok: true };
  return { ok: false, errors: fn.errors.map((e) => `${e.instancePath || "/"} ${e.message}${e.params && e.params.allowedValues ? " (" + e.params.allowedValues.join(", ") + ")" : ""}`) };
}
