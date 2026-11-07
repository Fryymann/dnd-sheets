// "Target is a Dragon": attacks with a vsDragon rider ({dmg, type, adv}) add it when the toggle is on.
// The toggle lives on the plan (S.plan.vsDragon) and saved plays (play.vsDragon) so existing plays keep it.
SheetModules.register({
  id: "dragon-rider",
  planButtons(ctx){
    return ctx.B.attacks.some(w => w.vsDragon) ? '<button class="filt" data-act="plan-dragon" aria-pressed="' + !!ctx.S.plan.vsDragon + '">Target is a Dragon</button>' : "";
  },
  attack(w, ctx){
    if (!(ctx.S.plan.vsDragon && w.vsDragon)) return null;
    return {adv: w.vsDragon.adv ? "vs Dragon" : null, extraDice: [w.vsDragon.dmg], types: [w.vsDragon.type]};
  },
  playChip(p){ return p.vsDragon ? '<span class="cost">vs Dragon</span>' : ""; },
  onAction(act, el, ctx){ if (act !== "plan-dragon") return false; ctx.S.plan.vsDragon = !ctx.S.plan.vsDragon; ctx.changed(); return true; },
});
