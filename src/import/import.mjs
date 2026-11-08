// DDB export → Notion: upsert game-data rows by DDB Key, write the Character Build's `ddb` half (never `custom`),
// sync the character row's relations and summary, and report orphaned overrides and play steps.
// Safe to re-run: unchanged rows and pages are not written.
import { parseExport } from "../ddb/parse-export.mjs";
import { readJson, writeJson, toRichTextChunks } from "../notion/pages.mjs";
import { rowProps, changedProps, hashOf, plainValue, keysOf } from "./rows.mjs";
import { alwaysResolves } from "../compile/keys.mjs";
import { compileEntries } from "../compile/compile.mjs";

// Order matters: rows referenced by relations are upserted first.
const ORDER = ["classes", "species", "feats", "subclasses", "features", "backgrounds", "spells", "items"];
const EMPTY_CUSTOM = () => ({ overrides: {}, extraEntries: [], fixes: [], modules: {}, notes: {} });

async function queryAll(notion, dataSourceId) {
  const out = [];
  let cursor;
  do {
    const r = await notion.dataSources.query({ data_source_id: dataSourceId, start_cursor: cursor, page_size: 100 });
    out.push(...r.results);
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return out;
}

async function listChildren(notion, id) {
  const out = [];
  let cursor;
  do {
    const r = await notion.blocks.children.list({ block_id: id, start_cursor: cursor });
    out.push(...r.results);
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return out;
}

// The character row's relations: property -> [database, DDB keys].
const MAX_RELATION = 100;
const relationKeys = (ddb) => ({
  Spells: ["spells", ddb.spells.map((s) => s.key)],
  "Rules Items": ["items", [...new Set(ddb.items.map((i) => i.key))]],
  Feats: ["feats", ddb.feats.map((f) => f.key)],
  Features: ["features", ddb.features.map((f) => f.key)],
  "Locked Features": ["features", (ddb.lockedFeatures || []).map((f) => f.key)],
  "Class Rows": ["classes", ddb.classes.map((k) => k.key)],
  "Subclass Rows": ["subclasses", ddb.classes.map((k) => k.subclassKey).filter(Boolean)],
  "Species Row": ["species", [ddb.species.key]],
  "Background Row": ["backgrounds", ddb.background ? [ddb.background.key] : []],
});

const codeBlock = (value) => ({ type: "code", code: { language: "json", rich_text: toRichTextChunks(JSON.stringify(value, null, 1)) } });
const h2 = (text) => ({ type: "heading_2", heading_2: { rich_text: toRichTextChunks(text) } });

export async function importCharacter(notion, { character, envelope, now = new Date(), ids, dryRun = false, decisions = null, nearMatchKeys = [] }) {
  const parsed = parseExport(envelope);
  const report = { created: {}, updated: {}, unchanged: {}, pendingChanged: [], orphans: [], checks: parsed.checks, buildPageId: null, dryRun };
  const link = (decisions && decisions.link) || {};
  const separate = new Set(((decisions && decisions.separate) || []).map((s) => s.ddbKey));
  const accepted = new Set(((decisions && decisions.acceptChanged) || []).map((a) => a.ddbKey));

  // A near match needs an answer (link or keep separate) before anything is written.
  const unresolved = ORDER.flatMap((db) => parsed.definitions[db])
    .filter((d) => nearMatchKeys.includes(d.ddbKey) && !(d.ddbKey in link) && !separate.has(d.ddbKey));
  if (unresolved.length) throw new Error(`Near-match definitions need a link or separate decision first: ${unresolved.map((d) => `${d.name} (${d.ddbKey})`).join(", ")}`);

  let fakeId = 0;
  const write = async (fn, fallback) => (dryRun ? fallback : fn());

  // ---- game-data rows ----
  const rowIds = {}; // db -> Map(ddbKey -> pageId)
  const compileRows = {}; // ddbKey -> the row as the compiler sees it (for the orphan check)
  const rowId = (db, key) => (key && rowIds[db] ? rowIds[db].get(key) : null) || null;
  // Read every database and check every link decision before the first write.
  const bare = (id) => String(id).replace(/-/g, "").toLowerCase();
  const loaded = {};
  const badLinks = [];
  for (const db of ORDER) {
    const pages = await queryAll(notion, ids.dataSources[db]);
    const existing = new Map();
    for (const p of pages) for (const k of keysOf(p)) existing.set(k, p);
    for (const def of parsed.definitions[db]) { // a link decision names the row that already is this definition
      if (!(def.ddbKey in link)) continue;
      const target = pages.find((p) => bare(p.id) === bare(link[def.ddbKey]));
      if (target) existing.set(def.ddbKey, target);
      else badLinks.push(`${def.name} (${def.ddbKey}) -> ${link[def.ddbKey]}`);
    }
    loaded[db] = existing;
  }
  if (badLinks.length) throw new Error(`Link decisions name pages that are not rows of the matching database: ${badLinks.join(", ")}`);

  // An accepted change is for one definition: a hash that is not this export's means the decisions file is stale.
  const defOf = new Map(ORDER.flatMap((db) => parsed.definitions[db]).map((d) => [d.ddbKey, d]));
  const stale = ((decisions && decisions.acceptChanged) || []).filter((a) => defOf.has(a.ddbKey) && a.hash !== hashOf(defOf.get(a.ddbKey).raw));
  if (stale.length) {
    throw new Error(`acceptChanged names a hash that is not this export's definition, so the decisions file is stale: `
      + `${stale.map((a) => `${defOf.get(a.ddbKey).name} (${a.ddbKey}) is ${hashOf(defOf.get(a.ddbKey).raw)}, not ${a.hash}`).join(", ")}. Re-plan and answer again. Nothing was written.`);
  }

  // Notion takes at most 100 ids in one relation write; refuse rather than drop some. Each key is the row it
  // resolves to now, or a new row of its own.
  const tooBig = Object.entries(relationKeys(parsed.ddb)).map(([name, [db, keys]]) => {
    const n = new Set(keys.map((k) => (loaded[db].get(k) ? loaded[db].get(k).id : `new:${k}`))).size;
    return [name, n];
  }).filter(([, n]) => n > MAX_RELATION);
  if (tooBig.length) {
    throw new Error(`Notion takes at most ${MAX_RELATION} ids in a relation, and this character's would have more: `
      + `${tooBig.map(([name, n]) => `${name} ${n}`).join(", ")}. Nothing was written.`);
  }

  for (const db of ORDER) {
    const dsId = ids.dataSources[db];
    const existing = loaded[db];
    const aliasAdds = new Map(); // page id -> {page, keys}: one DDB Aliases write per page, from the snapshot text plus every new key
    rowIds[db] = new Map([...existing].map(([k, p]) => [k, p.id]));
    report.created[db] = report.updated[db] = report.unchanged[db] = 0;
    for (const def of parsed.definitions[db]) {
      const have = existing.get(def.ddbKey);
      compileRows[def.ddbKey] = { db, ddbKey: def.ddbKey, name: def.name, legacy: def.legacy, raw: def.raw, sheetDefaults: {},
        defaultTiming: have ? plainValue(have.properties["Default Timing"]) : null,
        defaultIntent: have && have.properties["Default Intent"] ? have.properties["Default Intent"].multi_select.map((o) => o.name) : [] };
      if (!have) {
        const props = rowProps(db, def, rowId, now);
        if (db === "features" || db === "feats") props["Sheet Support"] = { select: { name: "Unreviewed" } };
        const created = await write(() => notion.pages.create({
          parent: { data_source_id: dsId }, properties: props,
          children: [h2("Sheet defaults"), codeBlock({}), h2("DDB definition"), codeBlock(def.raw)],
        }), { id: `dry-${++fakeId}` });
        rowIds[db].set(def.ddbKey, created.id);
        report.created[db]++;
        continue;
      }
      if (!keysOf(have).includes(def.ddbKey)) { // linked by decision: remember the key on the row
        if (!aliasAdds.has(have.id)) aliasAdds.set(have.id, { page: have, keys: [] });
        aliasAdds.get(have.id).keys.push(def.ddbKey);
      }
      const want = rowProps(db, def, rowId, null);
      delete want["DDB Key"]; // the row may know this definition by an alias; its own key stays
      if (want.Classes && have.properties.Classes) { // spell class lists grow across characters
        const names = new Set([...want.Classes.multi_select.map((o) => o.name), ...have.properties.Classes.multi_select.map((o) => o.name)]);
        want.Classes = { multi_select: [...names].map((name) => ({ name })) };
      }
      const changed = changedProps(want, have.properties);
      if (!changed.length) { report.unchanged[db]++; continue; }
      if (changed.includes("DDB Hash") && !accepted.has(def.ddbKey)) { // shared row: the whole update waits for a decision
        report.pendingChanged.push({ db, ddbKey: def.ddbKey, name: def.name });
        continue;
      }
      await write(async () => {
        await notion.pages.update({ page_id: have.id, properties: { ...Object.fromEntries(changed.map((k) => [k, want[k]])), Imported: { date: { start: now.toISOString().slice(0, 10) } } } });
        if (changed.includes("DDB Hash")) await writeJson(notion, have.id, def.raw, { heading: "DDB definition" });
      });
      report.updated[db]++;
    }
    for (const { page, keys } of aliasAdds.values()) {
      const have = String(plainValue(page.properties["DDB Aliases"]) || "").split(/\s+/).filter(Boolean);
      const aliases = [...new Set([...have, ...keys])].join(" ");
      await write(() => notion.pages.update({ page_id: page.id, properties: { "DDB Aliases": { rich_text: toRichTextChunks(aliases) } } }));
    }
  }

  // ---- Character Build page ----
  const charId = character.notion.character;
  let buildId = character.notion.characterBuild || null;
  if (!buildId) {
    const kid = (await listChildren(notion, charId)).find((b) => b.type === "child_page" && b.child_page.title === "Character Build");
    if (kid) buildId = kid.id;
  }
  let build = { schema: "character-build/1", ddb: null, custom: EMPTY_CUSTOM() };
  if (buildId) build = await readJson(notion, buildId);
  else {
    buildId = (await write(() => notion.pages.create({
      parent: { page_id: charId }, icon: { type: "emoji", emoji: "🧾" },
      properties: { title: { title: [{ type: "text", text: { content: "Character Build" } }] } },
    }), { id: "dry-build" })).id;
  }
  report.buildPageId = buildId;
  const nextBuild = { schema: "character-build/1", ddb: parsed.ddb, custom: build.custom || EMPTY_CUSTOM() };
  if (JSON.stringify(build.ddb) !== JSON.stringify(parsed.ddb) || build.schema !== "character-build/1") {
    await write(() => writeJson(notion, buildId, nextBuild, {
      intro: "What this character has, from the D&D Beyond export (ddb, replaced on every import), and how they use it (custom, never touched by imports). Read by the compiler.",
    }));
  }

  // ---- character row ----
  const ddb = parsed.ddb;
  const ref = (db, list) => ({ relation: list.map((k) => rowId(db, k)).filter(Boolean).map((id) => ({ id })) });
  const wantRow = {
    ...Object.fromEntries(Object.entries(relationKeys(ddb)).map(([name, [db, keys]]) => [name, ref(db, keys)])),
    Level: { number: ddb.identity.level }, HP: { number: ddb.hp.max },
    ...Object.fromEntries(Object.entries(ddb.abilities).map(([a, v]) => [a, { number: v }])),
    Class: { multi_select: ddb.classes.map((k) => ({ name: k.name })) },
    Subclass: { rich_text: [{ type: "text", text: { content: ddb.classes.filter((k) => k.subclass).map((k) => k.subclass).join(", ") } }] },
  };
  const row = await notion.pages.retrieve({ page_id: charId });
  const rowChanged = changedProps(wantRow, row.properties);
  if (rowChanged.length) await write(() => notion.pages.update({ page_id: charId, properties: Object.fromEntries(rowChanged.map((k) => [k, wantRow[k]])) }));

  // ---- orphans: checked against exactly the keys the compiled sheet will have ----
  const compiled = compileEntries(nextBuild, compileRows);
  const keys = new Set(compiled.entries.map((e) => e.key));
  const orphans = new Set(compiled.warnings.filter((w) => w.code === "orphaned-override").map((w) => w.key));
  if (character.notion.plays) {
    const plays = await readJson(notion, character.notion.plays);
    for (const p of plays.plays || []) for (const st of p.steps || []) if (!alwaysResolves(st.k) && !keys.has(st.k)) orphans.add(st.k);
  }
  report.orphans = [...orphans].sort();
  return report;
}

export { hashOf };
