// Mounts and other companions with their own stat blocks, HP and attacks, and riding one. Config: {extras: [stat block...],
// companions, mountCost}. A stat block can carry ridingNotes: [text] shown while it is ridden. State: {hp, riding, independent, strike}.
// Stat block numbers (ac, hp, pb, an action's hit, a skill's v) may be formulas such as "14 + PB + 3" or "150 + 10*LEVEL", and text
// fields (senses, text, dmg, notes...) may hold {formulas} such as "DC {8 + PB + CON}". PB and LEVEL are the rider's; STR..CHA are the
// block's own ability modifiers. Everything is read through extras(), which returns the stat blocks with formulas worked out.
(function(){
  let C; // ctx of the current call
  const xAmt = {};
  let showRules = true; // this device only; the banner's rules list can be folded away
  const esc = (s) => C.esc(s), sgn = (n) => C.sgn(n);
  const xMod = (v) => Math.floor((v - 10) / 2);
  // Formulas: + - * / (floor), parentheses, numbers and the names in vars. Returns null when it can't be read.
  function calc(src, vars){
    const re = /\s*(?:(\d+)|([A-Za-z]+)|([-+*\/()]))/y, tk = [];
    src = src.trim();
    let m;
    while (re.lastIndex < src.length && (m = re.exec(src))) tk.push(m[1] ? +m[1] : m[2] ? m[2].toUpperCase() : m[3]);
    if (re.lastIndex !== src.length) return null; // a failed sticky match resets lastIndex to 0
    let i = 0, bad = false;
    const atom = () => { const t = tk[i++]; if (typeof t === "number") return t; if (t === "("){ const v = add(); if (tk[i++] !== ")") bad = true; return v; }
      if (t === "-") return -atom(); if (typeof t === "string" && t in vars) return vars[t]; bad = true; return 0; };
    const mul = () => { let v = atom(); while (tk[i] === "*" || tk[i] === "/"){ const o = tk[i++], r = atom(); v = o === "*" ? v * r : (r ? Math.floor(v / r) : (bad = true, 0)); } return v; };
    const add = () => { let v = mul(); while (tk[i] === "+" || tk[i] === "-"){ const o = tk[i++], r = mul(); v = o === "+" ? v + r : v - r; } return v; };
    if (!tk.length) return null;
    const v = add();
    return bad || i < tk.length ? null : v;
  }
  function resolve(x, level){
    const vars = {PB: C.B.prof, LEVEL: level}, bad = [];
    C.ABIL.forEach(a => { vars[a] = xMod((x.abilities || {})[a] || 10); });
    const num = (v, what) => { if (typeof v !== "string" || /^\s*-?\d+\s*$/.test(v)) return typeof v === "string" ? +v : v; const n = calc(v, vars); if (n == null){ bad.push(what + ": " + v); return 0; } return n; };
    const txt = (v) => typeof v !== "string" ? v : v.replace(/\{([^{}]*)\}/g, (all, e) => { const n = calc(e, vars); if (n == null){ bad.push(all); return all; } return String(n); });
    const y = Object.assign({}, x, {exprBad: bad});
    ["ac", "hp", "pb"].forEach(k => { if (x[k] != null) y[k] = num(x[k], k); });
    ["acNote", "hpNote", "senses", "languages", "kind"].forEach(k => { if (x[k] != null) y[k] = txt(x[k]); });
    y.skills = (x.skills || []).map(k => Object.assign({}, k, {v: num(k.v, k.name)}));
    y.traits = (x.traits || []).map(t => Object.assign({}, t, {text: txt(t.text)}));
    y.actions = (x.actions || []).map(a => Object.assign({}, a, {text: txt(a.text), dmg: txt(a.dmg), range: txt(a.range), hit: a.hit == null ? a.hit : num(a.hit, a.name)}));
    y.notes = (x.notes || []).map(txt);
    y.ridingNotes = (x.ridingNotes || []).map(txt);
    return y;
  }
  let memo = null;
  function extras(){
    const raw = C.config.extras || [], level = ((C.SD || {}).identity || {}).level || 0, key = C.B.prof + "/" + level;
    if (!memo || memo.raw !== raw || memo.key !== key) memo = {raw, key, list: raw.map(x => resolve(x, level))};
    return memo.list;
  }
  const xHP = (x) => { const v = C.state.hp[x.id]; return typeof v === "number" ? Math.max(0, Math.min(x.hp, v)) : x.hp; };
  function extrasPanel(){
    const X = extras();
    if (!X.length) return '<p class="sub">No extras yet.</p>';
    let h = '<p class="std">A controlled mount moves as you direct and can only Dash, Disengage or Dodge. Mounted Combatant lets you take a hit meant for your mount, and it takes no damage on a successful DEX save.</p>';
    X.forEach((x, xi) => {
      const hp = xHP(x), pct = Math.round(hp / x.hp * 100), sp = x.speed || {};
      h += '<section class="xcard' + (hp <= 0 ? " xdown" : "") + '" aria-label="' + esc(x.name) + '"><div class="xhead"><div><h3>' + esc(x.name) + '</h3><div class="sub">' + esc([x.size, x.type].filter(Boolean).join(" ") + " · " + x.kind + (x.cr ? " · CR " + x.cr : "")) + '</div>' +
        (C.state.riding === x.id ? '<button class="btn" data-act="mnt-dismount">Dismount</button> <span class="chip">Riding</span>' : '<button class="btn" data-act="mnt-ride" data-id="' + esc(x.id) + '">Mount up</button>') + '</div>' +
        '<div class="xvitals"><div class="xv" title="' + esc(x.acNote || "") + '"><span class="lbl">AC</span><b>' + x.ac + '</b>' + (x.acNote ? '<span class="sub">barding</span>' : "") + '</div>' +
        '<div class="xv"><span class="lbl">Speed</span><b>' + (sp.walk || 0) + '</b>' + (sp.fly ? '<span class="sub">fly ' + sp.fly + ' ft</span>' : "") + '</div>' +
        '<div class="xv xhp" title="' + esc(x.hpNote || "") + '"><div><span class="lbl">HP</span><div><b>' + hp + '</b> <span class="sub">/ ' + x.hp + '</span></div><div class="hpbar' + (pct <= 25 ? " low" : "") + '" style="width:80px"><i style="width:' + pct + '%"></i></div></div>' +
        '<div class="hpctl"><input id="xamt-' + esc(x.id) + '" type="number" inputmode="numeric" min="0" data-xamt="' + esc(x.id) + '" value="' + esc(xAmt[x.id] || "") + '" aria-label="' + esc(x.name) + ' HP amount" placeholder="0"><button class="btn good" data-act="x-heal" data-id="' + esc(x.id) + '">Heal</button><button class="btn bad" data-act="x-dmg" data-id="' + esc(x.id) + '">Damage</button></div></div></div></div>' +
        '<div class="xbody"><div class="xabil">' + C.ABIL.map(a => { const v = (x.abilities || {})[a] || 10, sv = xMod(v) + ((x.saves || []).includes(a) ? (x.pb || 2) : 0);
          return '<div class="xab"><span class="lbl">' + a + '</span><button class="rb" data-act="d20" data-label="' + esc(x.name + " " + a + " check") + '" data-b="' + xMod(v) + '">' + sgn(xMod(v)) + '</button><div class="sc">' + v + ((x.saves || []).includes(a) ? " · save " + sgn(sv) : "") + '</div></div>'; }).join("") + '</div>' +
        '<div class="xline">' + ((x.saves || []).length ? '<span><b>Saves</b>' + x.saves.map(a => a + " " + sgn(xMod(x.abilities[a]) + (x.pb || 2))).join(", ") + '</span>' : "") +
          ((x.skills || []).length ? '<span><b>Skills</b>' + x.skills.map(k => esc(k.name) + " " + sgn(k.v)).join(", ") + '</span>' : "") +
          (x.senses ? '<span><b>Senses</b>' + esc(x.senses) + '</span>' : "") + (x.languages ? '<span><b>Languages</b>' + esc(x.languages) + '</span>' : "") + (x.hpDice ? '<span><b>Hit Dice</b>' + esc(x.hpDice) + '</span>' : "") + (x.exprBad.length ? '<span class="warnline">Can\'t read: ' + esc(x.exprBad.join("; ")) + '</span>' : "") + '</div>' +
        ((x.traits || []).length ? '<div class="xsec"><span class="lbl">Traits</span>' + x.traits.map(t => '<div class="xact"><span class="nm">' + esc(t.name) + '.</span><span>' + esc(t.text) + '</span></div>').join("") + '</div>' : "") +
        '<div class="xsec"><span class="lbl">Actions</span>' + (x.actions || []).map((a, ai) => '<div class="xact"><span class="nm">' + esc(a.name) + '</span>' +
          (a.hit != null ? '<span class="sub">' + esc(a.range || "") + '</span><button class="rb" data-act="x-hit" data-x="' + xi + '" data-a="' + ai + '">' + sgn(a.hit) + '</button><button class="rb" data-act="x-roll" data-x="' + xi + '" data-a="' + ai + '">' + esc(a.dmg + (a.extra ? "+" + a.extra : "")) + '</button><span class="sub">' + esc(a.type + (a.extraType ? " + " + a.extraType : "")) + '</span>' : '<span>' + esc(a.text || "") + '</span>') + '</div>').join("") + '</div>' +
        ((x.notes || []).length ? '<ul class="xnotes">' + x.notes.map(n => '<li>' + esc(n) + '</li>').join("") + '</ul>' : "") + '</div></section>';
    });
    return h;
  }
  const byId = (id) => extras().find(z => z.id === id);
  const SIZES = ["Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan"];
  const mountCost = () => { const n = Number(C.config.mountCost); return n >= 0 && C.config.mountCost != null ? n : 5; };
  const ridden = () => byId(C.state.riding);
  const hasMC = () => ((C.SD && C.SD.entries) || []).some(e => e.key === "feat:mounted-combatant");
  const down = (x) => xHP(x) <= 0;
  // Smaller than a Large mount means Medium or smaller; a Tiny mount has nothing smaller, so the rule never applies.
  const smallerThan = (size) => { const i = SIZES.indexOf(size); return i > 0 ? SIZES[i - 1] : null; };
  const speedOf = (x) => !x ? null : down(x) ? {walk: 0, fly: 0, note: x.name + " is down"} : {walk: (x.speed || {}).walk || 0, fly: (x.speed || {}).fly || 0,
    note: x.name + ((x.speed || {}).fly ? " · fly " + x.speed.fly + " ft" : "")};
  const baseOf = (x) => { const sp = speedOf(x); return sp ? Math.max(sp.walk, sp.fly) : C.B.speed.walk; };
  const chip = (act, label, on, extra) => '<button class="filt" data-act="' + act + '" aria-pressed="' + !!on + '"' + (extra || "") + '>' + esc(label) + '</button>';

  function rideBar(){
    const X = extras();
    if (!X.length) return "";
    const x = ridden();
    if (!x) return '<div class="concbar mntbar" role="status"><b>On foot</b><span class="sub">Not mounted.</span>' +
      X.map(z => '<button class="linkbtn" data-act="mnt-ride" data-id="' + esc(z.id) + '">Mount ' + esc(z.name) + '</button>').join("") + '</div>';
    const sp = x.speed || {}, hp = xHP(x), ind = !!C.state.independent, mc = hasMC(), small = smallerThan(x.size);
    const notes = [
      ind ? "Independent mount: it keeps its own place in the initiative order and moves and acts as it wishes."
          : "Controlled mount: it shares your initiative, moves as you direct, and can only Dash, Disengage or Dodge (its own action, not yours).",
      "Mounting or dismounting costs " + mountCost() + " ft of movement. You move with " + x.name + " and use its Speed.",
    ];
    if (mc){
      notes.push("Mounted Strike: Advantage on attack rolls against an unmounted creature within 5 ft of " + x.name + (small ? " that is " + small + " or smaller." : ": none, no size is smaller than " + x.size + "."));
      notes.push("Veer: you can make an attack that hits " + x.name + " hit you instead (not while you're Incapacitated).");
      notes.push("Leap Aside: if " + x.name + " gets a DEX save for half damage, it takes none on a success and half on a failure (neither of you Incapacitated).");
    }
    notes.push("If " + x.name + " is moved against its will or you're knocked Prone, make a DC 10 DEX save or fall off, landing Prone within 5 ft.");
    (x.ridingNotes || []).forEach(n => notes.push(n));
    return '<div class="concbar mntbar" role="status"><b>Mounted</b><span><b class="mname">' + esc(x.name) + '</b> · ' + (ind ? "independent" : "controlled") + '</span>' +
      '<span class="mstats">Speed ' + (sp.walk || 0) + (sp.fly ? " · fly " + sp.fly : "") + ' ft · AC ' + x.ac + ' · HP ' + hp + '/' + x.hp + '</span>' +
      (down(x) ? '<span class="warnline">' + esc(x.name) + ' is at 0 HP. Dismount.</span>' : "") +
      chip("mnt-indep", "Independent", ind) + (mc ? chip("mnt-strike", "Mounted Strike", C.state.strike) : "") +
      '<button class="btn" data-act="mnt-fall">Fall off? DEX save</button>' +
      '<button class="btn" data-act="mnt-dismount">Dismount</button>' +
      '<button class="linkbtn" data-act="tab" data-tab="mounts">Mount sheet</button>' +
      '<button class="linkbtn" data-act="mnt-rules" aria-expanded="' + showRules + '">' + (showRules ? "Hide" : "Show") + ' riding rules</button>' +
      (showRules ? '<ul class="mnotes">' + notes.map(n => '<li>' + esc(n) + '</li>').join("") + '</ul>' : "") + '</div>';
  }

  SheetModules.register({
    id: "mounts",
    tab: {label: "Mounts"},
    normalize(own, legacy, ctx){
      let hp = own && own.hp;
      if (!hp){
        hp = {};
        Object.entries(legacy.extras || {}).forEach(([id, v]) => { if (v && typeof v.hp === "number") hp[id] = v.hp; });
      }
      C = ctx;
      const ids = extras().map(z => z.id), riding = own && ids.includes(own.riding) ? own.riding : null;
      return {hp, riding, independent: !!(own && own.independent), strike: !!(own && own.strike)};
    },
    renderTab(ctx){ C = ctx; return extrasPanel(); },
    bar(ctx){ C = ctx; return rideBar(); },
    speed(ctx){ C = ctx; return speedOf(ridden()); },
    // Plan steps: mount and dismount cost movement; a controlled mount's own Dash, Disengage and Dodge are its action, not yours.
    steps(ctx){
      C = ctx;
      const X = extras();
      if (!X.length) return [];
      const cost = mountCost(), ft = cost + " ft of movement";
      return X.map(z => ({k: "mnt:mount:" + z.id, name: "Mount " + z.name, time: "Movement", intent: ["Move"], moveFt: cost, desc: "Climb onto " + z.name + " (" + ft + "). Until you dismount you use its Speed and its stats show in the banner."}))
        .concat([{k: "mnt:dismount", name: "Dismount", time: "Movement", intent: ["Move"], moveFt: cost, desc: "Get off your mount (" + ft + ")."},
          {k: "mnt:dash", name: "Mount: Dash", time: "Other", intent: ["Move"], dash: true, desc: "Your controlled mount takes the Dash action: it gains extra movement equal to its Speed. This is its action, not yours."},
          {k: "mnt:disengage", name: "Mount: Disengage", time: "Other", intent: ["Move", "Protect"], desc: "Your controlled mount takes the Disengage action: its movement doesn't provoke Opportunity Attacks. This is its action, not yours."},
          {k: "mnt:dodge", name: "Mount: Dodge", time: "Other", intent: ["Protect"], desc: "Your controlled mount takes the Dodge action. This is its action, not yours."}]);
    },
    // Speed for the round is the best of where you start and wherever the plan's unfinished mount and dismount steps leave you.
    plan(steps, ctx, extra){
      C = ctx;
      let at = C.state.riding;
      const apply = (st) => { if (st.k === "mnt:dismount") at = null; else if (st.k.indexOf("mnt:mount:") === 0) at = st.k.slice(10); return at; };
      (extra.before || []).forEach(apply);
      let speed = baseOf(byId(at));
      const warns = [];
      steps.forEach(st => {
        if (st.k.indexOf("mnt:mount:") === 0){
          const z = byId(st.k.slice(10));
          if (at) warns.push("Dismount " + ((byId(at) || {}).name || "your mount") + " before you mount " + (z ? z.name : "another") + ".");
          if (z && down(z)) warns.push(z.name + " is at 0 HP.");
        } else if (st.k === "mnt:dismount" && !at) warns.push("You're not mounted, so there's nothing to dismount.");
        else if (/^mnt:(dash|disengage|dodge)$/.test(st.k)){
          if (!at) warns.push("Mount: " + st.k.slice(4) + " needs you to be mounted at that point.");
          else if (C.state.independent) warns.push(byId(at).name + " is independent: it takes its own turn, not these actions.");
        }
        apply(st);
        speed = Math.max(speed, baseOf(byId(at)));
      });
      return {speed, warns};
    },
    stepDone(st, e, on, ctx){
      if (!e || e.k.indexOf("mnt:") !== 0 || !(e.k === "mnt:dismount" || e.k.indexOf("mnt:mount:") === 0)) return;
      if (on){ st.spent = st.spent || {}; st.spent.mnt = {was: ctx.state.riding || null}; ctx.state.riding = e.k === "mnt:dismount" ? null : e.k.slice(10); }
      else ctx.state.riding = ((st.spent || {}).mnt || {}).was || null;
    },
    // Mounted Strike: Advantage on the attack, when you've said the target qualifies.
    attack(w, ctx){ C = ctx; return ctx.state.riding && ctx.state.strike && hasMC() ? {adv: "Mounted Strike"} : null; },
    onAction(act, el, ctx){
      C = ctx;
      const X = extras();
      if (act === "mnt-ride"){ if (byId(el.dataset.id)){ ctx.state.riding = el.dataset.id; ctx.changed(); } return true; }
      if (act === "mnt-rules"){ showRules = !showRules; ctx.render(); return true; }
      if (act === "mnt-dismount"){ ctx.state.riding = null; ctx.changed(); return true; }
      if (act === "mnt-indep"){ ctx.state.independent = !ctx.state.independent; ctx.changed(); return true; }
      if (act === "mnt-strike"){ ctx.state.strike = !ctx.state.strike; ctx.changed(); return true; }
      if (act === "mnt-fall"){ ctx.rollD20("Fall off? DEX save (DC 10)", ctx.saveBonus("DEX")); return true; }
      if (act === "x-heal" || act === "x-dmg"){ const z = byId(el.dataset.id), n = parseInt(xAmt[el.dataset.id], 10); if (z && n > 0){ const cur = xHP(z); ctx.state.hp[z.id] = act === "x-heal" ? Math.min(z.hp, cur + n) : Math.max(0, cur - n); xAmt[z.id] = ""; ctx.changed(); } return true; }
      if (act === "x-hit"){ const z = X[+el.dataset.x], a = z && z.actions[+el.dataset.a]; if (a) ctx.rollD20(z.name + ": " + a.name, a.hit, {dmg: a.dmg + (a.extra ? "+" + a.extra : ""), name: z.name + ": " + a.name}); return true; }
      if (act === "x-roll"){ const z = X[+el.dataset.x], a = z && z.actions[+el.dataset.a]; if (a) ctx.rollDamage(z.name + ": " + a.name, a.dmg + (a.extra ? "+" + a.extra : ""), false); return true; }
      return false;
    },
    onInput(el){ if (!el.dataset.xamt) return false; xAmt[el.dataset.xamt] = el.value; return true; },
    onRest(kind, ctx){ if (kind === "long"){ ctx.state.hp = {}; ctx.state.riding = null; ctx.state.strike = false; } },
    restNote(kind, ctx){ return kind === "long" && (C = ctx, extras()).length ? " Your companions are healed." : ""; },
  });
})();
