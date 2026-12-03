const MODIFIER_GROUPS = {extras:1,defauts:-1};

export function rankCoverage(modifier) {
  const coverage = modifier.rankCoverage;
  if (coverage?.mode !== "partial" && coverage?.mode !== "independent") return;
  if (!Number.isSafeInteger(coverage.rank) || coverage.rank < 1 || !Number.isSafeInteger(coverage.unitCost) || coverage.unitCost < 0) return;
  const first = coverage.first ?? 1;
  if (!Number.isSafeInteger(first) || first < 1) return;
  return {...coverage,first};
}

function pointsPerRank(rate) {
  return rate > 0 ? rate : 1/(2-rate);
}

function rankPoints(rank, rate, partialModifiers) {
  if (!partialModifiers.length) return rate > 0 ? rank*rate : Math.ceil(rank/(2-rate));
  const changes = new Map([[1,0],[rank+1,0]]);
  const add = (position, value) => changes.set(position,(changes.get(position) ?? 0)+value);
  for (const {first,rank:count,adjustment} of partialModifiers) {
    if (first > rank) continue;
    add(first,adjustment);
    add(first + Math.min(count,rank-first+1),-adjustment);
  }
  let cost = 0;
  let start = 1;
  for (const [position,delta] of [...changes].sort(([a],[b]) => a-b)) {
    cost += (position-start)*pointsPerRank(rate);
    rate += delta;
    start = position;
  }
  // Sum fractional sections before rounding, allowing for floating-point error at whole totals.
  const nearest = Math.round(cost);
  return Math.abs(cost-nearest) <= Number.EPSILON*Math.max(1,cost)*changes.size ? nearest : Math.ceil(cost);
}

export function pricedModifiers(system, rank = system.cout.rang ?? 0) {
  const {cout,extraCost,special} = system;
  const nativeDynamicFee = special === "dynamique" && cout.modfixe !== undefined ? 1 : 0;
  const scoped = [];
  let perRank = 0;
  let flat = 0;
  for (const [group,sign] of Object.entries(MODIFIER_GROUPS)) {
    for (const [index,modifier] of Object.entries(system[group] ?? {})) {
      const coverage = rankCoverage(modifier);
      if (coverage) {
        scoped.push({group,index,...coverage,adjustment:sign*coverage.unitCost});
      } else {
        const cost = modifier.data?.cout;
        const amount = sign*(cost?.value ?? 0);
        if (cost?.fixe) flat += amount;
        else perRank += amount;
      }
    }
  }
  if (!scoped.length) {
    perRank = extraCost?.rang ?? cout.modrang ?? perRank;
    flat = extraCost?.fixe ?? (cout.modfixe === undefined ? flat : cout.modfixe-nativeDynamicFee);
  }
  const rate = (cout.parrang ?? 0)+perRank;
  const baseRankCost = rankPoints(rank,rate,[]);
  const partialModifiers = [];
  const nativeCosts = [];
  let adjustedRankCost = baseRankCost;
  let independent = 0;
  for (const modifier of scoped) {
    let adjustment = modifier.adjustment*modifier.rank;
    if (modifier.mode === "independent") {
      independent += adjustment;
    } else {
      partialModifiers.push(modifier);
      const nextRankCost = rankPoints(rank,rate,partialModifiers);
      adjustment = nextRankCost-adjustedRankCost;
      adjustedRankCost = nextRankCost;
    }
    // The native data model accepts flat costs and one whole-power rate.
    nativeCosts.push({group:modifier.group,index:modifier.index,value:Math.abs(adjustment)});
  }
  return {perRank,flat,rate,rankCost:adjustedRankCost,partial:adjustedRankCost-baseRankCost,independent,
    hasPartial:partialModifiers.length > 0,nativeCosts};
}

export function syncNativeModifierCosts(item, changed) {
  if (item.type !== "pouvoir") return;
  const {expandObject,mergeObject,setProperty} = foundry.utils;
  const {system:updates} = expandObject(changed);
  if (!updates || (!updates.extras && !updates.defauts && updates.cout?.rang === undefined && updates.cout?.parrang === undefined)) return;

  const next = mergeObject(item.toObject().system,updates,{inplace:false,performDeletions:true});
  let modified = false;
  for (const {group,index,value} of pricedModifiers(next).nativeCosts) {
    const cost = next[group][index].data?.cout;
    if (cost?.fixe === true && cost.rang === false && cost.value === value) continue;
    setProperty(updates,`${group}.${index}.data.cout`,{...cost,fixe:true,rang:false,value});
    modified = true;
  }
  if (!modified) return;
  for (const key of Object.keys(changed)) {
    if (key.startsWith("system.")) delete changed[key];
  }
  changed.system = updates;
}
