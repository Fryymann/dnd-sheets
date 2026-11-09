// Derives the sheet's spell block (attack, save, dice, parts, duration) from one DDB spell definition.
// Pure: no I/O. Returns only the fields it can derive.

const ABILITIES = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];
const UNIT = { Round: ["round", 1], Minute: ["minute", 10], Hour: ["hour", 600], Day: ["day", 14400] };

const diceStr = (d) => (d && d.diceCount && d.diceValue ? `${d.diceCount}d${d.diceValue}` : null);

// Higher-level definitions live on each modifier in DDB exports; fall back to the definition's own.
const higherOf = (raw, m) => {
  const own = (m.atHigherLevels && m.atHigherLevels.higherLevelDefinitions) || [];
  return own.length ? own : (raw.atHigherLevels && raw.atHigherLevels.higherLevelDefinitions) || [];
};

function formula(raw, m, level) {
  const higher = higherOf(raw, m);
  const out = { base: diceStr(m.die) };
  const flat = m.die && m.die.fixedValue;
  if (raw.scaleType === "characterlevel") {
    const hit = higher.filter((h) => diceStr(h.dice) && h.level <= level).sort((a, b) => b.level - a.level)[0];
    if (hit) out.base = diceStr(hit.dice);
  } else if (raw.scaleType === "spellscale") {
    const per = higher.length ? diceStr(higher[0].dice) : null;
    if (per) out.per = per;
  }
  if (flat) out.flat = flat;
  return out;
}

const sameFormula = (a, b) => a.base === b.base && a.per === b.per && a.flat === b.flat;

function durationOf(raw) {
  const d = raw.duration;
  if (!d || (d.durationType !== "Time" && d.durationType !== "Concentration")) return null;
  const unit = UNIT[d.durationUnit];
  const n = d.durationInterval;
  if (!unit || !(n > 0)) return null;
  return { text: `${n} ${unit[0]}${n === 1 ? "" : "s"}`, rounds: n * unit[1] };
}

export function spellFromDdb(raw, { level, ability } = {}) {
  const out = {};
  if (raw.requiresAttackRoll) out.attack = true;
  if (raw.requiresSavingThrow && raw.saveDcAbilityId >= 1 && raw.saveDcAbilityId <= 6) out.save = ABILITIES[raw.saveDcAbilityId - 1];

  const mods = raw.modifiers || [];
  const dmg = mods.filter((m) => m.type === "damage" && diceStr(m.die)).map((m) => ({ ...formula(raw, m, level), type: m.subType }));
  if (dmg.length) {
    if (dmg.every((f) => sameFormula(f, dmg[0]))) {
      const types = [...new Set(dmg.map((f) => f.type))];
      const { type, ...f } = dmg[0];
      out.dice = { ...f, type: types[0] };
      if (types.length > 1) out.dice.types = types;
      if (out.attack) out.dice.onHit = true;
    } else {
      out.parts = dmg.map(({ base, per, flat, type }) => ({ base, ...(per ? { per } : {}), ...(flat ? { flat } : {}), type }));
    }
  } else {
    const heal = mods.find((m) => m.type === "bonus" && m.subType === "hit-points" && diceStr(m.die));
    if (heal) {
      const f = formula(raw, heal, level);
      out.dice = { ...f, ...(heal.usePrimaryStat && ability ? { mod: ability } : {}), type: "healing", kind: "heal" };
    }
  }

  const duration = durationOf(raw);
  if (duration) out.duration = duration;
  return out;
}
