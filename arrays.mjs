import {ID} from "./appearance.mjs";
import {pricedModifiers} from "./modifier-pricing.mjs";

export const ARRAY_TYPES = {none:"None",standard:"Standard",dynamic:"Dynamic"};
export const ARRAY_ROLES = {base:"Base Power",alternate:"Alternate Effect",dynamic:"Dynamic Effect"};

export function inPowerSet(item) {
  return Object.values(item.actor?.getFlag?.(ID,"powerSets") ?? {})
    .some(set => Array.isArray(set?.members) && set.members.includes(item.id));
}

export function arrayRole(item) {
  const {special,link} = item.system;
  if (special === "alternatif") return "alternate";
  if (item.getFlag(ID,"arrayRole") === "dynamic" || (special === "dynamique" && link)) return "dynamic";
  return "base";
}

export function arrayMembers(item) {
  return item.actor?.items?.filter(other => other.type === "pouvoir" && other.id !== item.id &&
    other.system.link === item.id && arrayRole(other) !== "base") ?? [];
}

export function arrayType(base) {
  if (base.getFlag(ID,"powerSetRanked")) return "none";
  const configured = base.getFlag(ID,"arrayType");
  if (configured === "standard" || configured === "dynamic") return configured;
  if (base.system.special === "dynamique") return "dynamic";
  const members = arrayMembers(base);
  if (members.some(member => arrayRole(member) === "dynamic")) return "dynamic";
  return members.length ? "standard" : "none";
}

export function arrayBases(item) {
  return (item.actor?.items?.filter(other => other.type === "pouvoir" && other.id !== item.id &&
    !other.system.link && arrayRole(other) === "base" && !inPowerSet(other)) ?? []).sort((a,b) => a.name.localeCompare(b.name));
}

export function linkedArrayBase(item, candidates = arrayBases(item)) {
  if (arrayRole(item) === "base" || !item.system.link) return undefined;
  return candidates.find(base => base.id === item.system.link);
}

export function effectPricing(item, rank) {
  const {perRank,flat,rate,rankCost,partial,independent,hasPartial,nativeCosts} = pricedModifiers(item.system,rank);
  const {cout} = item.system;
  const misc = item.getFlag(ID,"useMiscPP") ? (cout.divers ?? 0) : 0;
  return {perRank,flat,misc,partial,independent,hasPartial,nativeCosts,rate:rate > 0 ? rate : `1:${2 - rate}`,
    cost:Math.max(rankCost + flat + misc + independent,1)};
}

function explicitLimit(base) {
  const limit = base.getFlag(ID,"arrayLimit");
  return Number.isSafeInteger(limit) && limit > 0 ? limit : undefined;
}

export function powerPricing(item) {
  const role = arrayRole(item);
  const isMember = role !== "base";
  const linkedBase = isMember ? linkedArrayBase(item) : undefined;
  const base = isMember ? linkedBase : item;
  const type = base ? arrayType(base) : "none";
  const isArrayBase = !isMember && type !== "none";
  const effect = effectPricing(item);
  const limit = base && explicitLimit(base);
  const barePool = type !== "none" && !base.system.cout.rang && !base.system.effetsprincipaux && !base.getFlag(ID,"baseEffect");
  const baseCost = barePool ? 0 : (isMember && linkedBase ? effectPricing(base).cost : effect.cost);
  const budget = type !== "none" ? limit ?? baseCost : undefined;
  const poolOnly = isArrayBase && barePool;
  const primaryChoices = barePool && limit ? arrayMembers(base)
    .filter(member => type === "dynamic" || arrayRole(member) !== "dynamic")
    .map(member => ({id:member.id,name:member.name,cost:effectPricing(member).cost}))
    .sort((a,b) => b.cost-a.cost || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)) : [];
  const configuredPrimary = primaryChoices.find(member => member.id === base.getFlag(ID,"arrayPrimary"));
  const primary = configuredPrimary ?? primaryChoices[0];
  const isPrimary = isMember && primary?.id === item.id;
  const dynamicSurcharge = isArrayBase && type === "dynamic" ? 1 : 0;
  const total = isArrayBase ? Math.max(budget,baseCost) + dynamicSurcharge : effect.cost;
  const overBudget = budget !== undefined && !poolOnly && effect.cost > budget;
  const incompatible = role === "dynamic" && type === "standard";
  const paid = linkedBase ? (isPrimary ? 0 : type === "dynamic" ? 2 : 1) : total;
  return {role,isMember,isArrayBase,linkedBase,type,limit,budget,poolOnly,dynamicSurcharge,total,paid,overBudget,incompatible,
    primary,primaryChoices,configuredPrimary,isPrimary,missingBase:isMember && !linkedBase,...effect};
}
