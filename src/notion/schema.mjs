// What the Notion side should look like (spec §5). Data only, plus planSetup, which compares it with
// what exists. Relations name their target by key ("classes", "characters") and are resolved to data
// source ids when applied. Notion adds back-relation properties on the far side of dual relations;
// planSetup ignores properties it didn't ask for.

export const TIMINGS = ["Attack", "Action", "Bonus Action", "Reaction", "Rider", "Movement", "Free", "Passive", "Other"];
export const INTENTS = ["Damage", "Control", "Buff", "Debuff", "Protect", "Heal", "Move", "Reveal", "Utility"];
export const ABILITIES = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];

const opts = (names) => names.map((name) => ({ name }));
const text = () => ({ type: "rich_text", rich_text: {} });
const num = () => ({ type: "number", number: { format: "number" } });
const check = () => ({ type: "checkbox", checkbox: {} });
const select = (names = []) => ({ type: "select", select: { options: opts(names) } });
const multi = (names = []) => ({ type: "multi_select", multi_select: { options: opts(names) } });
const rel = (to, dual = false) => ({ type: "relation", to, dual });

export const COMMON_PROPS = {
  Name: { type: "title", title: {} },
  "DDB Key": text(),
  "DDB Hash": text(),
  Legacy: check(),
  Homebrew: check(),
  Reviewed: check(),
  Source: text(),
  "Default Timing": select(TIMINGS),
  "Default Intent": multi(INTENTS),
  Imported: { type: "date", date: {} },
  "DDB Aliases": text(), // space-separated DDB keys that also mean this row
  "Sync Decisions": text(), // JSON list of sync decisions made about this row
};

export const SHEET_SUPPORT = ["Unreviewed", "Nothing needed", "Resource", "Per-turn pool", "Module candidate", "Module built"];

export const GAME_DATA_DBS = [
  { key: "spells", title: "Spells", icon: "✨", properties: {
    Level: num(), School: select(), "Casting Time": text(), Range: text(), Concentration: check(), Ritual: check(), Classes: multi() } },
  { key: "items", title: "Rules Items", icon: "🗡️", properties: {
    Category: select(), Rarity: select(["Common", "Uncommon", "Rare", "Very Rare", "Legendary", "Artifact"]),
    Attunement: check(), Weight: num(), Damage: text(), Properties: multi() } },
  { key: "classes", title: "Classes", icon: "🛡️", properties: { "Hit Die": num(), "Spellcasting Ability": select(ABILITIES) } },
  { key: "subclasses", title: "Subclasses", icon: "🔰", properties: { Class: rel("classes") } },
  { key: "features", title: "Features", icon: "📜", properties: {
    Kind: select(["Class", "Subclass", "Species"]), Level: num(), Class: rel("classes"), Subclass: rel("subclasses"), Species: rel("species"), "Sheet Support": select(SHEET_SUPPORT) } },
  { key: "species", title: "Species", icon: "🧬", properties: { Size: select(), Speed: num() } },
  { key: "feats", title: "Feats", icon: "🎖️", properties: {
    Category: select(["Origin", "General", "Fighting Style", "Epic Boon"]), Repeatable: check(), "Sheet Support": select(SHEET_SUPPORT) } },
  { key: "backgrounds", title: "Backgrounds", icon: "🎒", properties: { "Origin Feat": rel("feats") } },
];

export const CHARACTER_PROPS = {
  Spells: rel("spells", true),
  "Rules Items": rel("items", true),
  Feats: rel("feats", true),
  Features: rel("features", true),
  "Locked Features": rel("features", true),
  "Class Rows": rel("classes", true),
  "Subclass Rows": rel("subclasses", true),
  "Species Row": rel("species", true),
  "Background Row": rel("backgrounds", true),
  "Sheet Modules": multi(["Atlas", "Tinker", "Mounts", "Dragon Rider"]),
  "Sheet Mode": select(["Live", "Standalone"]),
};

export const ITEMS_ARTIFACTS_PROPS = { "Rules Item": rel("items") };

export const GAME_DATA_PAGE_TITLE = "D&D: Game Data";

// existing: {gameDataPageId, dbs: {key: {dataSourceId, properties: {name: type}}}, characters: {properties}, itemsArtifacts: {properties}}
// returns actions: {kind: "createPage"} | {kind: "createDb", key} | {kind: "addProperty", target, name, def}
//                | {kind: "conflict", target, name, expected, actual}
export function planSetup(existing) {
  const actions = [];
  const later = [];
  if (!existing.gameDataPageId) actions.push({ kind: "createPage" });

  const compare = (target, have, want, splitRelations) => {
    for (const [name, def] of Object.entries(want)) {
      const actual = have[name];
      if (actual === undefined) (splitRelations && def.type === "relation" ? later : actions).push({ kind: "addProperty", target, name, def });
      else if (actual !== def.type) actions.push({ kind: "conflict", target, name, expected: def.type, actual });
    }
  };

  for (const db of GAME_DATA_DBS) {
    const all = { ...COMMON_PROPS, ...db.properties };
    const have = existing.dbs[db.key];
    if (!have) {
      actions.push({ kind: "createDb", key: db.key });
      for (const [name, def] of Object.entries(all)) if (def.type === "relation") later.push({ kind: "addProperty", target: db.key, name, def });
    } else compare(db.key, have.properties, all, true);
  }
  compare("characters", existing.characters.properties, CHARACTER_PROPS, true);
  compare("itemsArtifacts", existing.itemsArtifacts.properties, ITEMS_ARTIFACTS_PROPS, true);
  return [...actions, ...later];
}

// Turns a property definition into the Notion API's request shape. ids: {key: dataSourceId}.
export function toRequest(def, ids) {
  if (def.type !== "relation") {
    const { type, ...rest } = def;
    return { type, ...rest };
  }
  const data_source_id = ids[def.to];
  if (!data_source_id) throw new Error(`No data source id for relation target "${def.to}".`);
  return { type: "relation", relation: def.dual ? { data_source_id, type: "dual_property", dual_property: {} } : { data_source_id, type: "single_property", single_property: {} } };
}
