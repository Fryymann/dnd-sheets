// Read and write the single fenced JSON block on a Notion page, or the block under a "## <heading>".
// Notion limits: 2,000 characters per rich-text item, 100 items per block, so one block holds < 200 KB.
export const MAX_JSON_CHARS = 190000;
const CHUNK = 2000;

export class PageTooLargeError extends Error {
  constructor(pageId, chars) {
    super(`JSON for page ${pageId} is ${chars} characters; the limit is ${MAX_JSON_CHARS}.`);
    this.name = "PageTooLargeError";
    this.chars = chars;
  }
}

export function toRichTextChunks(text) {
  const out = [];
  for (let i = 0; i < text.length; ) {
    let end = Math.min(i + CHUNK, text.length);
    const c = text.charCodeAt(end - 1);
    if (end < text.length && c >= 0xd800 && c <= 0xdbff) end -= 1; // don't split a surrogate pair
    out.push({ type: "text", text: { content: text.slice(i, end) } });
    i = end;
  }
  return out;
}

const rtText = (rt) => (rt || []).map((t) => t.plain_text ?? (t.text && t.text.content) ?? "").join("");

async function listAll(notion, pageId) {
  const all = [];
  let cursor;
  do {
    const r = await notion.blocks.children.list({ block_id: pageId, start_cursor: cursor, page_size: 100 });
    all.push(...r.results);
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return all;
}

// Returns {heading, block}: the heading block (if asked for) and the code block that belongs to it.
function locate(blocks, pageId, heading) {
  if (heading) {
    const hi = blocks.findIndex((b) => b.type === "heading_2" && rtText(b.heading_2.rich_text).trim() === heading);
    if (hi < 0) return { heading: null, block: null };
    for (let i = hi + 1; i < blocks.length; i++) {
      if (blocks[i].type === "heading_2") break;
      if (blocks[i].type === "code") return { heading: blocks[hi], block: blocks[i] };
    }
    return { heading: blocks[hi], block: null };
  }
  const codes = blocks.filter((b) => b.type === "code");
  if (codes.length > 1) throw new Error(`Page ${pageId} has ${codes.length} code blocks; expected one.`);
  return { heading: null, block: codes[0] || null };
}

export async function readJson(notion, pageId, { heading } = {}) {
  const { block } = locate(await listAll(notion, pageId), pageId, heading);
  if (!block) throw new Error(`Page ${pageId} has no JSON block${heading ? ` under "${heading}"` : ""}.`);
  const text = rtText(block.code.rich_text).replace(/^```(?:json)?\s*\n?|\n?```\s*$/g, "");
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`Page ${pageId}: the JSON block${heading ? ` under "${heading}"` : ""} doesn't parse: ${e.message}`);
  }
}

export async function writeJson(notion, pageId, value, { heading, intro } = {}) {
  const text = JSON.stringify(value, null, 1);
  if (text.length > MAX_JSON_CHARS) throw new PageTooLargeError(pageId, text.length);
  const codeBlock = { type: "code", code: { language: "json", rich_text: toRichTextChunks(text) } };
  const blocks = await listAll(notion, pageId);
  const found = locate(blocks, pageId, heading);
  if (found.block) {
    await notion.blocks.update({ block_id: found.block.id, code: codeBlock.code });
    return;
  }
  const add = [];
  if (!blocks.length && intro) add.push({ type: "paragraph", paragraph: { rich_text: toRichTextChunks(intro) } });
  if (heading && !found.heading) add.push({ type: "heading_2", heading_2: { rich_text: toRichTextChunks(heading) } });
  add.push(codeBlock);
  const position = found.heading ? { type: "after_block", after_block: { id: found.heading.id } } : undefined;
  await notion.blocks.children.append({ block_id: pageId, children: add, ...(position ? { position } : {}) });
}
