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

  const api = {
    calls,
    writes: () => calls.filter((c) => write(c.name)),
    /** Test helper: put blocks on a page directly. */
    seed(pageId, list) { addBlocks(pageId, list); },
    blocks: {
      async update({ block_id, ...rest }) {
        rec("blocks.update", { block_id, ...rest });
        const b = blocks.get(block_id);
        if (!b) throw Object.assign(new Error("no block " + block_id), { status: 404 });
        Object.assign(b, structuredClone(rest));
        return b;
      },
      children: {
        async list({ block_id, start_cursor, page_size = 100 }) {
          rec("blocks.children.list", { block_id, start_cursor });
          const arr = children.get(block_id) || [];
          const from = start_cursor ? Number(start_cursor) : 0;
          const results = arr.slice(from, from + Math.min(page_size, 100));
          const next = from + results.length;
          return { results: structuredClone(results), has_more: next < arr.length, next_cursor: next < arr.length ? String(next) : null };
        },
        async append({ block_id, children: list, position }) {
          rec("blocks.children.append", { block_id, n: list.length, position });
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
