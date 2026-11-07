// Tinker's Magic (Artificer): make mundane items from a list, limited by a resource. Config: {res, tool, items}.
(function(){
  let C; // ctx of the current call
  let tinkSel = null;
  const esc = (s) => C.esc(s);
  function tinkerHTML(){
    const T = C.config, r = C.resBy(T.res), left = r ? r.max - (C.S.used[r.id] || 0) : 0;
    const hasTool = (C.B.inventory || []).some(x => x.name === T.tool);
    let h = '<div class="sect" id="tinker"><h3>Tinker\'s Magic <span>' + left + ' / ' + (r ? r.max : 0) + ' uses left · Magic action · lasts until your next long rest</span></h3>';
    if (!hasTool) h += '<p class="small warnline">You need ' + esc(T.tool) + ' in hand to use this, and they aren\'t in your inventory.</p>';
    if (C.state.made.length) h += '<p class="lbl" style="margin:0 0 6px">Made since your last long rest</p><div class="chips" style="margin-bottom:12px">' + C.state.made.map((n, i) => '<span class="chip tmade">' + esc(n) + (i === C.state.made.length - 1 ? '<button class="linkbtn" data-act="tink-undo" title="Made it by mistake? Removes it and gives the use back">Undo</button>' : '<button class="linkbtn" data-act="tink-drop" data-i="' + i + '" aria-label="Remove ' + esc(n) + '">Gone</button>') + '</span>').join("") + '</div>';
    h += '<p class="small muted" style="margin:0 0 8px">Pick an item to see what it does.</p><div class="tgrid" role="group" aria-label="Tinker\'s Magic items">' +
      T.items.map(n => '<button class="filt" data-act="tink-sel" data-name="' + esc(n) + '" aria-pressed="' + (tinkSel === n) + '">' + esc(n) + '</button>').join("") + '</div>';
    if (tinkSel){ const k = "item:" + C.slug(tinkSel);
      h += '<div class="tdet"><div class="tdh"><b>' + esc(tinkSel) + '</b><button class="btn primary" data-act="tink-make" data-name="' + esc(tinkSel) + '"' + (left > 0 ? "" : " disabled") + '>' + (left > 0 ? "Make it (" + left + " left)" : "No uses left") + '</button></div>' + C.rulesHTML(k) + '</div>'; }
    return h + '</div>';
  }
  SheetModules.register({
    id: "tinker",
    normalize(own, legacy, ctx){
      const items = (ctx.config && ctx.config.items) || [];
      const made = own && Array.isArray(own.made) ? own.made : Array.isArray(legacy.tinkered) ? legacy.tinkered : [];
      return {made: made.filter(x => items.includes(x))};
    },
    inventorySection(ctx){ C = ctx; return ctx.config.items ? tinkerHTML() : ""; },
    onAction(act, el, ctx){
      const st = ctx.state, r = ctx.resBy(ctx.config.res);
      if (act === "tink-sel"){ tinkSel = tinkSel === el.dataset.name ? null : el.dataset.name; ctx.render(); return true; }
      if (act === "tink-make"){ if (r && (ctx.S.used[r.id] || 0) < r.max){ ctx.S.used[r.id] = (ctx.S.used[r.id] || 0) + 1; st.made.push(el.dataset.name); ctx.changed(); } return true; }
      if (act === "tink-undo"){ if (st.made.length){ st.made.pop(); if (r) ctx.S.used[r.id] = Math.max(0, (ctx.S.used[r.id] || 0) - 1); ctx.changed(); } return true; }
      if (act === "tink-drop"){ st.made.splice(+el.dataset.i, 1); ctx.changed(); return true; }
      return false;
    },
    onRest(kind, ctx){ if (kind === "long") ctx.state.made = []; },
    restNote(kind, ctx){ const n = ctx.state.made.length; return kind === "long" && n ? " Your " + n + " Tinker's Magic item" + (n > 1 ? "s vanish." : " vanishes.") : ""; },
  });
})();
