function defenseRank(actor, defense) {
  if (!defense) return undefined;
  const byItem = (values, total = 0, replace = false) => {
    for (const [id,multiplier] of Object.entries(values ?? {})) {
      const item = actor.items.get(id);
      if (!item) continue;
      const rank = item.system.special === "dynamique" ? item.system.cout?.rangDyn : item.system.cout?.rang ?? item.system.rang;
      const modifier = (Number(rank) || 0)*Number(multiplier);
      total = replace ? Math.max(total,modifier) : total+modifier;
    }
    return total;
  };
  // Prepared defense totals include bruises, maneuvers and some conditions.
  const replacement = byItem(defense.surchargeranks,defense.surcharge ?? 0,true);
  return replacement || [defense.base,defense.carac,defense.divers,defense.bonuses,byItem(defense.ranks)]
    .reduce((total,value) => total+(Number(value) || 0),0);
}

export function overLimitDefenses(actor) {
  const pl = Number(actor.system.puissance);
  const result = new Set();
  if (!Number.isFinite(pl) || pl < 0) return result;
  for (const [a,b] of [["esquive","robustesse"],["parade","robustesse"],["vigueur","volonte"]]) {
    const first = defenseRank(actor,actor.system.defense?.[a]);
    const second = defenseRank(actor,actor.system.defense?.[b]);
    if (first !== undefined && second !== undefined && first+second > 2*pl) { result.add(a); result.add(b); }
  }
  return result;
}

export function powerLevelWarnings(actor, skills, actions) {
  const system = actor.system;
  const pl = Number(system.puissance);
  if (!Number.isFinite(pl) || pl < 0) return [];
  const warnings = [];
  const check = (label, value, limit) => {
    if (typeof value === "number" && Number.isFinite(value) && value > limit) warnings.push({label,value,limit});
  };
  for (const [first,second,label] of [
    ["esquive","robustesse","Dodge + Toughness"],["parade","robustesse","Parry + Toughness"],["vigueur","volonte","Fortitude + Will"]
  ]) {
    const a = defenseRank(actor,system.defense?.[first]);
    const b = defenseRank(actor,system.defense?.[second]);
    if (a !== undefined && b !== undefined) check(label,a+b,2*pl);
  }
  for (const skill of skills) {
    if (!skill.disabled) check(skill.name,skill.score,pl+10);
  }
  for (const action of actions) {
    const warning = actionPowerLevelWarning(actor,action);
    if (warning) warnings.push(warning);
  }
  return warnings;
}

export function actionPowerLevelWarning(actor, action) {
  const pl = Number(actor.system.puissance);
  if (!Number.isFinite(pl) || pl < 0 || !action.attack) return;
  const noRoll = action.noAttack || action.area !== "—";
  if (noRoll && !action.resisted) return;
  const rank = Math.max(...String(action.rank).split(" / ").map(Number));
  const value = noRoll ? rank : Number(action.score)+rank;
  const limit = noRoll ? pl : 2*pl;
  if (rank >= 0 && Number.isFinite(value) && value > limit) {
    return {label:action.name+(noRoll ? " effect rank" : " attack + effect"),value,limit};
  }
}
