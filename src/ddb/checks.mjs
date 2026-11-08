// Fields in DDB exports that look plausible but are wrong (toki_sheet/DEVLOG.md, "The four bad fields").
// The parser already works around each one; these checks say so in the import report, so a human can
// compare the affected numbers with the real sheet.
export function runChecks(ddb, raw) {
  const c = raw;
  const out = [];
  const slots = c.spellSlots || [];
  if (ddb.slots.length && slots.every((s) => !s.available)) {
    out.push({ code: "suspect-spellslots", field: "spellSlots[].available", ddbValue: 0,
      note: `All zero in the export; slots taken from the class table instead: ${ddb.slots.join("/")}.` });
  }
  if (ddb.pact && (c.pactMagic || []).every((s) => !s.available)) {
    out.push({ code: "suspect-pactmagic", field: "pactMagic[].available", ddbValue: 0,
      note: `All zero in the export; pact slots taken from the Warlock table instead: ${ddb.pact.count} × level ${ddb.pact.level}.` });
  }
  const all = [...(c.classSpells || []).flatMap((g) => g.spells || [])];
  if (all.length && all.every((s) => !s.prepared)) {
    out.push({ code: "suspect-prepared", field: "classSpells[].spells[].prepared", ddbValue: false,
      note: "Every prepared flag is false; prepared state can't be read from DDB. Set it on the sheet or in Character Build custom." });
  }
  for (const i of c.inventory || []) {
    const d = i.definition || {};
    const named = /\+(\d)/.exec(d.name || "");
    const granted = (d.grantedModifiers || []).filter((m) => m.type === "bonus" && /attack|damage|magic|armor-class/.test(m.subType || "")).map((m) => m.fixedValue ?? m.value).filter((v) => typeof v === "number");
    const best = granted.length ? Math.max(...granted) : 0;
    if ((named && Number(named[1]) !== best) || (!named && best)) {
      out.push({ code: "suspect-magic-bonus", field: `inventory "${d.name}" grantedModifiers`, ddbValue: best,
        note: `Name says ${named ? "+" + named[1] : "no bonus"}; granted modifiers say +${best}. The sheet uses the granted modifiers.` });
    }
  }
  if ((c.modifiers ? Object.values(c.modifiers).flat() : []).some((m) => m && m.isGranted === false && /-score$/.test(m.subType || ""))) {
    out.push({ code: "info-chosen-asi", field: "modifiers[].isGranted", ddbValue: false,
      note: "Chosen ability score increases are counted (isGranted:false still applies)." });
  }
  return out;
}
