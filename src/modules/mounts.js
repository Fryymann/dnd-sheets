// Mounts and other companions with their own stat blocks, HP and attacks. Config: {extras: [stat block...], companions}.
(function(){
  let C; // ctx of the current call
  const xAmt = {};
  const esc = (s) => C.esc(s), sgn = (n) => C.sgn(n);
  const xMod = (v) => Math.floor((v - 10) / 2);
  const xHP = (x) => { const v = C.state.hp[x.id]; return typeof v === "number" ? Math.max(0, Math.min(x.hp, v)) : x.hp; };
  function extrasPanel(){
    const X = C.config.extras || [];
    if (!X.length) return '<p class="sub">No extras yet.</p>';
    let h = '<p class="std">A controlled mount moves as you direct and can only Dash, Disengage or Dodge. Mounted Combatant lets you take a hit meant for your mount, and it takes no damage on a successful DEX save.</p>';
    X.forEach((x, xi) => {
      const hp = xHP(x), pct = Math.round(hp / x.hp * 100), sp = x.speed || {};
      h += '<section class="xcard' + (hp <= 0 ? " xdown" : "") + '" aria-label="' + esc(x.name) + '"><div class="xhead"><div><h3>' + esc(x.name) + '</h3><div class="sub">' + esc([x.size, x.type].filter(Boolean).join(" ") + " · " + x.kind + (x.cr ? " · CR " + x.cr : "")) + '</div></div>' +
        '<div class="xvitals"><div class="xv" title="' + esc(x.acNote || "") + '"><span class="lbl">AC</span><b>' + x.ac + '</b>' + (x.acNote ? '<span class="sub">barding</span>' : "") + '</div>' +
        '<div class="xv"><span class="lbl">Speed</span><b>' + (sp.walk || 0) + '</b>' + (sp.fly ? '<span class="sub">fly ' + sp.fly + ' ft</span>' : "") + '</div>' +
        '<div class="xv xhp"><div><span class="lbl">HP</span><div><b>' + hp + '</b> <span class="sub">/ ' + x.hp + '</span></div><div class="hpbar' + (pct <= 25 ? " low" : "") + '" style="width:80px"><i style="width:' + pct + '%"></i></div></div>' +
        '<div class="hpctl"><input id="xamt-' + esc(x.id) + '" type="number" inputmode="numeric" min="0" data-xamt="' + esc(x.id) + '" value="' + esc(xAmt[x.id] || "") + '" aria-label="' + esc(x.name) + ' HP amount" placeholder="0"><button class="btn good" data-act="x-heal" data-id="' + esc(x.id) + '">Heal</button><button class="btn bad" data-act="x-dmg" data-id="' + esc(x.id) + '">Damage</button></div></div></div></div>' +
        '<div class="xbody"><div class="xabil">' + C.ABIL.map(a => { const v = (x.abilities || {})[a] || 10, sv = xMod(v) + ((x.saves || []).includes(a) ? (x.pb || 2) : 0);
          return '<div class="xab"><span class="lbl">' + a + '</span><button class="rb" data-act="d20" data-label="' + esc(x.name + " " + a + " check") + '" data-b="' + xMod(v) + '">' + sgn(xMod(v)) + '</button><div class="sc">' + v + ((x.saves || []).includes(a) ? " · save " + sgn(sv) : "") + '</div></div>'; }).join("") + '</div>' +
        '<div class="xline">' + ((x.saves || []).length ? '<span><b>Saves</b>' + x.saves.map(a => a + " " + sgn(xMod(x.abilities[a]) + (x.pb || 2))).join(", ") + '</span>' : "") +
          ((x.skills || []).length ? '<span><b>Skills</b>' + x.skills.map(k => esc(k.name) + " " + sgn(k.v)).join(", ") + '</span>' : "") +
          (x.senses ? '<span><b>Senses</b>' + esc(x.senses) + '</span>' : "") + (x.languages ? '<span><b>Languages</b>' + esc(x.languages) + '</span>' : "") + '<span><b>Hit Dice</b>' + esc(x.hpDice || "") + '</span></div>' +
        ((x.traits || []).length ? '<div class="xsec"><span class="lbl">Traits</span>' + x.traits.map(t => '<div class="xact"><span class="nm">' + esc(t.name) + '.</span><span>' + esc(t.text) + '</span></div>').join("") + '</div>' : "") +
        '<div class="xsec"><span class="lbl">Actions</span>' + (x.actions || []).map((a, ai) => '<div class="xact"><span class="nm">' + esc(a.name) + '</span>' +
          (a.hit != null ? '<span class="sub">' + esc(a.range || "") + '</span><button class="rb" data-act="x-hit" data-x="' + xi + '" data-a="' + ai + '">' + sgn(a.hit) + '</button><button class="rb" data-act="x-roll" data-x="' + xi + '" data-a="' + ai + '">' + esc(a.dmg + (a.extra ? "+" + a.extra : "")) + '</button><span class="sub">' + esc(a.type + (a.extraType ? " + " + a.extraType : "")) + '</span>' : '<span>' + esc(a.text || "") + '</span>') + '</div>').join("") + '</div>' +
        ((x.notes || []).length ? '<ul class="xnotes">' + x.notes.map(n => '<li>' + esc(n) + '</li>').join("") + '</ul>' : "") + '</div></section>';
    });
    return h;
  }
  const byId = (id) => (C.config.extras || []).find(z => z.id === id);
  SheetModules.register({
    id: "mounts",
    tab: {label: "Mounts"},
    normalize(own, legacy){
      if (own && own.hp) return {hp: own.hp};
      const hp = {};
      Object.entries(legacy.extras || {}).forEach(([id, v]) => { if (v && typeof v.hp === "number") hp[id] = v.hp; });
      return {hp};
    },
    renderTab(ctx){ C = ctx; return extrasPanel(); },
    onAction(act, el, ctx){
      C = ctx;
      const X = ctx.config.extras || [];
      if (act === "x-heal" || act === "x-dmg"){ const z = byId(el.dataset.id), n = parseInt(xAmt[el.dataset.id], 10); if (z && n > 0){ const cur = xHP(z); ctx.state.hp[z.id] = act === "x-heal" ? Math.min(z.hp, cur + n) : Math.max(0, cur - n); xAmt[z.id] = ""; ctx.changed(); } return true; }
      if (act === "x-hit"){ const z = X[+el.dataset.x], a = z && z.actions[+el.dataset.a]; if (a) ctx.rollD20(z.name + ": " + a.name, a.hit, {dmg: a.dmg + (a.extra ? "+" + a.extra : ""), name: z.name + ": " + a.name}); return true; }
      if (act === "x-roll"){ const z = X[+el.dataset.x], a = z && z.actions[+el.dataset.a]; if (a) ctx.rollDamage(z.name + ": " + a.name, a.dmg + (a.extra ? "+" + a.extra : ""), false); return true; }
      return false;
    },
    onInput(el){ if (!el.dataset.xamt) return false; xAmt[el.dataset.xamt] = el.value; return true; },
    onRest(kind, ctx){ if (kind === "long") ctx.state.hp = {}; },
    restNote(kind, ctx){ return kind === "long" && (ctx.config.extras || []).length ? " Your companions are healed." : ""; },
  });
})();
