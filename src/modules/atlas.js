// Adventurer's Atlas (Cartographer): map holders add a die to Initiative. Config: {name, max, initDice, tool, note}.
(function(){
  let C; // ctx of the current call
  const esc = (s) => C.esc(s);
  function atlasBox(){
    const A = C.config; if (!A || !A.max) return "";
    const hs = C.state.holders, over = hs.length > A.max;
    return '<section class="box atlas"><h2>' + esc(A.name) + '</h2><div class="boxbody">' +
      '<div class="row" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px"><button class="filt" data-act="atlas-on" aria-pressed="' + !!C.state.on + '">' + (C.state.on ? "Maps are out" : "No maps made") + '</button><span class="small muted">' + hs.length + ' / ' + A.max + ' holders' + (over ? " · too many" : "") + '</span></div>' +
      '<label class="lbl" for="atlasHolders">Map holders</label><input id="atlasHolders" class="capq" data-atlas="1" value="' + esc(hs.join(", ")) + '" placeholder="Names, comma separated" autocomplete="off">' +
      '<p class="small muted" style="margin:0">' + esc(A.note) + '</p></div></section>';
  }
  SheetModules.register({
    id: "atlas",
    normalize(own, legacy){
      const at = own || legacy.atlas || {};
      return {on: !!at.on, holders: Array.isArray(at.holders) ? at.holders.filter(x => typeof x === "string" && x.trim()).slice(0, 12) : []};
    },
    initiative(ctx){ C = ctx; return C.config.max ? (C.state.on ? {dice: C.config.initDice, note: "Atlas map included"} : {dice: null, note: "No Atlas maps made"}) : null; },
    sideBox(ctx){ C = ctx; return atlasBox(); },
    restNote(kind, ctx){ return kind === "long" && ctx.config.max ? " If you hold " + ctx.esc(ctx.config.tool || "the tools") + ", you can remake your maps for new holders." : ""; },
    onAction(act, el, ctx){ if (act !== "atlas-on") return false; ctx.state.on = !ctx.state.on; ctx.changed(); return true; },
    onInput(el, ctx){ if (!el.dataset.atlas) return false; ctx.state.holders = el.value.split(",").map(x => x.trim()).filter(Boolean); ctx.persist(); return true; },
    onChange(el, ctx){ if (!el.dataset.atlas) return false; ctx.render(); return true; },
  });
})();
