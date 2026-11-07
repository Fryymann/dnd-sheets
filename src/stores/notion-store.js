// Live sheets: data and state live in Notion, reached through the viewer's Notion connector (artifact `mcp`
// capability). Page ids come from the build config. Errors are thrown as McpError-like {code, message}.
(function(){
  const C = window.SHEET_CONFIG, SERVER = "Notion";
  let mcp;
  async function client(){
    if (mcp !== undefined) return mcp;
    try { mcp = window.claude && window.claude.use ? await window.claude.use("mcp") : null; } catch(e){ mcp = null; }
    return mcp;
  }
  function fence(payload){
    const text = typeof payload === "string" ? payload : payload && typeof payload.text === "string" ? payload.text : JSON.stringify(payload || "");
    const m = text.match(/```json\s*\n([\s\S]*?)\n```/);
    if (!m) throw {code: "parse", message: "No JSON code block found on the Notion page."};
    try { return JSON.parse(m[1]); } catch(e){ throw {code: "parse", message: "The JSON block on the Notion page has a syntax error: " + e.message}; }
  }
  async function read(id, refresh){
    const m = await client();
    if (!m) throw {code: "not_granted"};
    if (!id) throw {code: "parse", message: "This sheet has no Sheet Data page yet. Run the compiler, then rebuild the sheet."};
    const r = await m.callTool(SERVER, "notion-fetch", {id}, refresh ? {cache: {refresh: true}} : {cache: false});
    return fence(r.payload);
  }
  async function write(id, value){
    const m = await client();
    if (!m) throw {code: "not_granted"};
    await m.callTool(SERVER, "notion-update-page", {page_id: id, command: "replace_content", new_str: "```json\n" + JSON.stringify(value, null, 1) + "\n```"}, {cache: false});
  }
  window.SheetStore = {
    mode: "live",
    available: async () => !!(await client()),
    async loadSheetData(refresh){
      const sd = await read(C.notion.sheetData, refresh);
      if (sd.rulesPage){
        const rr = await read(sd.rulesPage, refresh);
        sd.entries.forEach(e => { if (rr.entries && rr.entries[e.key]) e.rules = rr.entries[e.key]; });
      }
      return sd;
    },
    loadState: (refresh) => read(C.notion.state, refresh),
    saveState: (s) => write(C.notion.state, s),
    loadPlays: (refresh) => read(C.notion.plays, refresh),
    savePlays: (p) => write(C.notion.plays, p),
  };
})();
