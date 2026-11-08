// Game-data row properties: what the importer writes, and how to compare with what Notion has.
import { createHash } from "node:crypto";

// Raw fields that vary by character for the same DDB key, so they must not count as "DDB changed this definition".
// Evidence (tests/fixtures/ddb, compared across bob, toki, tythus, bjorn, dyp; 42 keys shared by 2+ characters):
// only `prerequisites` differs, on feats|1088085227:1789209 (War Caster) between bjorn and dyp.
export const VOLATILE_FIELDS = ["prerequisites"];

export function stableDefinition(raw) {
  const out = { ...raw };
  for (const f of VOLATILE_FIELDS) delete out[f];
  return out;
}

export const hashOf = (raw) => createHash("sha1").update(JSON.stringify(stableDefinition(raw))).digest("hex").slice(0, 16);
const t = (s) => [{ type: "text", text: { content: String(s ?? "").slice(0, 2000) } }];
const sel = (v) => ({ select: v ? { name: String(v).replace(/,/g, " ").slice(0, 100) } : null });
const multi = (vs) => ({ multi_select: [...new Set((vs || []).filter(Boolean).map((v) => String(v).replace(/,/g, " ").slice(0, 100)))].map((name) => ({ name })) });
const rel = (ids) => ({ relation: (ids || []).filter(Boolean).map((id) => ({ id })) });
const num = (v) => ({ number: typeof v === "number" ? v : null });

// def: a parseExport Definition. rowId(db, ddbKey) -> Notion page id (for relations).
export function rowProps(db, def, rowId, now) {
  const p = def.props;
  const props = {
    Name: { title: t(def.name) }, "DDB Key": { rich_text: t(def.ddbKey) }, "DDB Hash": { rich_text: t(hashOf(def.raw)) },
    Legacy: { checkbox: def.legacy }, Homebrew: { checkbox: def.homebrew }, Source: { rich_text: t(def.source) },
  };
  if (db === "spells") Object.assign(props, { Level: num(p.level), School: sel(p.school), "Casting Time": { rich_text: t(p.castingTime) }, Range: { rich_text: t(p.range) }, Concentration: { checkbox: !!p.concentration }, Ritual: { checkbox: !!p.ritual }, Classes: multi(p.classes) });
  if (db === "items") Object.assign(props, { Category: sel(p.category), Rarity: sel(p.rarity), Attunement: { checkbox: !!p.attunement }, Weight: num(p.weight), Damage: { rich_text: t(p.damage) }, Properties: multi(p.properties) });
  if (db === "classes") Object.assign(props, { "Hit Die": num(p.hitDie), "Spellcasting Ability": sel(p.spellcastingAbility) });
  if (db === "subclasses") Object.assign(props, { Class: rel([rowId("classes", p.classKey)]) });
  if (db === "features") Object.assign(props, { Kind: sel(p.kind), Level: num(p.level), Class: rel([rowId("classes", p.classKey)]), Subclass: rel([rowId("subclasses", p.subclassKey)]), Species: rel([rowId("species", p.speciesKey)]) });
  if (db === "species") Object.assign(props, { Size: sel(p.size), Speed: num(p.speed) });
  if (db === "feats") Object.assign(props, { Category: sel(p.category), Repeatable: { checkbox: !!p.repeatable } });
  if (db === "backgrounds") Object.assign(props, { "Origin Feat": rel([rowId("feats", p.originFeatKey)]) });
  if (now) props.Imported = { date: { start: now.toISOString().slice(0, 10) } };
  return props;
}

// Every DDB key a row answers to: its DDB Key plus the space-separated DDB Aliases.
export function keysOf(page) {
  const primary = plainValue(page.properties["DDB Key"]);
  const aliases = String(plainValue(page.properties["DDB Aliases"]) || "").split(/\s+/).filter(Boolean);
  return [...new Set([primary, ...aliases].filter(Boolean))];
}

// Reduce request- or response-shaped property values to comparable plain values.
export function plainValue(v) {
  if (!v) return null;
  if (v.title) return v.title.map((x) => x.plain_text ?? x.text.content).join("");
  if (v.rich_text) return v.rich_text.map((x) => x.plain_text ?? x.text.content).join("");
  if ("select" in v) return v.select ? v.select.name : null;
  if (v.multi_select) return v.multi_select.map((o) => o.name).sort().join("|");
  if (v.relation) return v.relation.map((r) => r.id.replace(/-/g, "")).sort().join("|");
  if ("number" in v) return v.number;
  if ("checkbox" in v) return v.checkbox;
  if ("date" in v) return v.date ? v.date.start : null;
  return JSON.stringify(v);
}

// Names of properties in `want` whose value differs from `have` (Imported is ignored).
export function changedProps(want, have) {
  return Object.keys(want).filter((k) => k !== "Imported" && plainValue(want[k]) !== plainValue(have[k]));
}
