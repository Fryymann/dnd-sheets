// Standalone sheets: Sheet Data and starting plays are embedded in the page; state and plays save in this
// browser. Every storage call is wrapped: storage can be missing (private window) and the sheet still works.
(function(){
  const C = window.SHEET_CONFIG;
  const key = (k) => "sheet:" + C.slug + ":" + k;
  const get = (k) => { try { const v = localStorage.getItem(key(k)); return v ? JSON.parse(v) : null; } catch(e){ return null; } };
  const put = (k, v) => { try { localStorage.setItem(key(k), JSON.stringify(v)); } catch(e){} };
  window.SheetStore = {
    mode: "standalone",
    available: async () => true,
    loadSheetData: async () => JSON.parse(JSON.stringify(window.SHEET_DATA)),
    loadState: async () => get("state"),
    saveState: async (s) => put("state", s),
    loadPlays: async () => get("plays") || JSON.parse(JSON.stringify(window.SHEET_PLAYS || {schema: "sheet-plays/1", plays: []})),
    savePlays: async (p) => put("plays", p),
    // The friend's own changes (sheet-edits/1), applied on top of the embedded Sheet Data.
    loadEdits: async () => get("edits"),
    saveEdits: async (e) => put("edits", e),
  };
})();
