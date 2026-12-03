const advantageNames = {
  contact:/^close attack(?:\s+\d+)?$/i,
  distance:/^ranged attack(?:\s+\d+)?$/i
};

export function attackRange(actor,attack) {
  if (attack.links?.skill && attack.type === "combatdistance") return "distance";
  if (attack.links?.skill && attack.type === "combatcontact") return "contact";
  if (["contact","distance"].includes(attack.mm3csRange)) return attack.mm3csRange;
  const power = actor.items.get(attack.links?.pwr);
  const gear = actor.getFlag("mm3e-character-sheets","equipmentActions")?.[attack._id];
  const range = power?.system.portee ?? gear?.range;
  if (range === "distance" || range === "contact") return range;
  if (attack.type === "combatdistance") return "distance";
  if (attack.type === "combatcontact") return "contact";
  return attack.save?.passive?.type === "esquive" ? "distance" : "contact";
}

function accuracyRanks(modifiers,pattern) {
  let ranks = 0;
  for (const modifier of Object.values(modifiers ?? {})) {
    const match = pattern.exec(modifier.name?.trim());
    if (match) {
      const value = Number(modifier.rankCoverage?.rank ?? modifier.rankInfo?.rank ?? match[1] ?? modifier.data?.cout?.value ?? 1);
      if (Number.isFinite(value)) ranks += Math.max(0,value);
    }
  }
  return ranks;
}

export function characterAttackBonus(actor,attack) {
  const range = attackRange(actor,attack);
  const close = range === "contact";
  const ability = actor.system.caracteristique?.[close ? "combativite" : "dexterite"];
  const skills = actor.system.competence?.[close ? "combatcontact" : "combatdistance"]?.list;
  const skill = attack.links?.skill && Object.values(skills ?? {}).find(row => row._id === attack.links.skill);
  const advantages = actor.items.filter(item => item.type === "talent" && advantageNames[range].test(item.name.trim()));
  const power = actor.items.get(attack.links?.pwr)?.system;
  const accurate = accuracyRanks(power?.extras,/^accurate\b(?:\s+(\d+))?/i);
  const inaccurate = accuracyRanks(power?.defauts,/^inaccurate\b(?:\s+(\d+))?/i);
  return Number(ability?.total ?? 0) + Number(skill?.rang ?? 0) +
    advantages.reduce((sum,item) => sum + Number(item.system.rang ?? 1),0) +
    2*(accurate-inaccurate) + Number(attack.mod?.atk ?? 0);
}
