// In-memory stand-in for the parts of @notionhq/client the scripts use. Records every call in `calls`.
// Blocks: pages and blocks share one id space; children lists are paged 100 at a time like the real API.
import { randomUUID } from "node:crypto";

export function fakeNotion() {
  const children = new Map(); // parent id -> block[]
  const blocks = new Map(); // id -> block
  const calls = [];
  const rec = (name, args) => calls.push({ name, args });
  const write = (name) => !/\.(list|retrieve|query)$/.test(name);

  function addBlocks(parent, list, position) {
    const arr = children.get(parent) || [];
    let at = arr.length;
    if (position && position.type === "start") at = 0;
    if (position && position.type === "after_block") at = arr.findIndex((b) => b.id === position.after_block.id) + 1;
    const made = list.map((b) => ({ ...structuredClone(b), id: randomUUID(), object: "block" }));
    made.forEach((b) => blocks.set(b.id, b));
    arr.splice(at, 0, ...made);
    children.set(parent, arr);
    return made;
  }

  // Pages: id -> {id, parent, properties (response shape), in_trash}
  const pages = new Map();
  const toResponse = (props) => {
    const out = {};
    for (const [name, v] of Object.entries(props || {})) {
      if (v.title) out[name] = { type: "title", title: v.title.map((t) => ({ ...t, plain_text: t.text.content })) };
      else if (v.rich_text) out[name] = { type: "rich_text", rich_text: v.rich_text.map((t) => ({ ...t, plain_text: t.text.content })) };
      else if ("select" in v) out[name] = { type: "select", select: v.select };
      else if (v.multi_select) out[name] = { type: "multi_select", multi_select: v.multi_select };
      else if (v.relation) out[name] = { type: "relation", relation: v.relation };
      else if ("number" in v) out[name] = { type: "number", number: v.number };
      else if ("checkbox" in v) out[name] = { type: "checkbox", checkbox: v.checkbox };
      else if ("date" in v) out[name] = { type: "date", date: v.date };
      else out[name] = v;
    }
    return out;
  };
  let failOn = null; // {call: n, status} — throw once on the nth call
  let n = 0;
  const maybeFail = () => {
    n++;
    if (failOn && n === failOn.call) { const s = failOn.status; failOn = null; throw Object.assign(new Error("HTTP " + s), { status: s, headers: {} }); }
  };

  // Data source schemas: every data source has every property the scripts read, unless a test drops one.
  const dropped = new Map(); // data source id -> Set(property name)
  const SCHEMA = ["Name", "DDB Key", "DDB Hash", "DDB Aliases", "Sync Decisions", "Sheet Support", "Locked Features", "DnD Beyond"];

  const api = {
    calls,
    pagesById: pages,
    writes: () => calls.filter((c) => write(c.name)),
    failOnce(call, status) { failOn = { call, status }; n = 0; },
    /** Test helper: make a data source lack a property (as before setup-notion.mjs added it). */
    dropProperty(dataSourceId, name) { if (!dropped.has(dataSourceId)) dropped.set(dataSourceId, new Set()); dropped.get(dataSourceId).add(name); },
    /** Test helper: put blocks on a page directly. */
    seed(pageId, list) { addBlocks(pageId, list); },
    /** Test helper: create a page with response-shaped properties. */
    seedPage(id, parent, properties = {}) { pages.set(id, { id, parent, properties: toResponse(properties) }); return id; },
    pages: {
      async create({ parent, properties, children: kids, icon }) {
        maybeFail(); rec("pages.create", { parent, properties });
        const id = randomUUID();
        pages.set(id, { id, parent, properties: toResponse(properties), icon });
        if (parent.page_id) {
          const title = Object.values(properties).find((p) => p.title);
          addBlocks(parent.page_id, [{ type: "child_page", child_page: { title: title ? title.title.map((t) => t.text.content).join("") : "" } }]);
          const arr = children.get(parent.page_id); arr[arr.length - 1].id = id; blocks.set(id, arr[arr.length - 1]);
        }
        if (kids) addBlocks(id, kids);
        return { id, object: "page", properties: pages.get(id).properties };
      },
      async update({ page_id, properties, in_trash }) {
        maybeFail(); rec("pages.update", { page_id, properties, in_trash });
        const p = pages.get(page_id);
        if (!p) throw Object.assign(new Error("no page " + page_id), { status: 404 });
        Object.assign(p.properties, toResponse(properties));
        if (in_trash !== undefined) p.in_trash = in_trash;
        return p;
      },
      async retrieve({ page_id }) {
        maybeFail(); rec("pages.retrieve", { page_id });
        const p = pages.get(page_id);
        if (!p) throw Object.assign(new Error("no page " + page_id), { status: 404 });
        return structuredClone(p);
      },
    },
    dataSources: {
      async retrieve({ data_source_id }) {
        maybeFail(); rec("dataSources.retrieve", { data_source_id });
        const gone = dropped.get(data_source_id) || new Set();
        return { id: data_source_id, object: "data_source", properties: Object.fromEntries(SCHEMA.filter((p) => !gone.has(p)).map((p) => [p, { name: p }])) };
      },
      async query({ data_source_id, start_cursor, page_size = 100 }) {
        maybeFail(); rec("dataSources.query", { data_source_id, start_cursor });
        const all = [...pages.values()].filter((p) => p.parent && p.parent.data_source_id === data_source_id && !p.in_trash);
        const from = start_cursor ? Number(start_cursor) : 0;
        const results = all.slice(from, from + page_size);
        const next = from + results.length;
        return { results: structuredClone(results), has_more: next < all.length, next_cursor: next < all.length ? String(next) : null };
      },
    },
    blocks: {
      async update({ block_id, ...rest }) {
        maybeFail(); rec("blocks.update", { block_id, ...rest });
        const b = blocks.get(block_id);
        if (!b) throw Object.assign(new Error("no block " + block_id), { status: 404 });
        Object.assign(b, structuredClone(rest));
        return b;
      },
      children: {
        async list({ block_id, start_cursor, page_size = 100 }) {
          maybeFail(); rec("blocks.children.list", { block_id, start_cursor });
          const arr = children.get(block_id) || [];
          const from = start_cursor ? Number(start_cursor) : 0;
          const results = arr.slice(from, from + Math.min(page_size, 100));
          const next = from + results.length;
          return { results: structuredClone(results), has_more: next < arr.length, next_cursor: next < arr.length ? String(next) : null };
        },
        async append({ block_id, children: list, position }) {
          maybeFail(); rec("blocks.children.append", { block_id, n: list.length, position });
          if (list.length > 100) throw Object.assign(new Error("too many children"), { status: 400 });
          for (const b of list) {
            const rt = b[b.type] && b[b.type].rich_text;
            if (rt && rt.length > 100) throw Object.assign(new Error("rich_text over 100 items"), { status: 400 });
            if (rt && rt.some((t) => t.text.content.length > 2000)) throw Object.assign(new Error("text over 2000"), { status: 400 });
          }
          return { results: addBlocks(block_id, list, position) };
        },
      },
    },
  };
  return api;
}

export const h2 = (text) => ({ type: "heading_2", heading_2: { rich_text: [{ type: "text", text: { content: text }, plain_text: text }] } });
export const code = (text) => ({ type: "code", code: { language: "json", rich_text: [{ type: "text", text: { content: text }, plain_text: text }] } });
export const para = (text) => ({ type: "paragraph", paragraph: { rich_text: [{ type: "text", text: { content: text }, plain_text: text }] } });
