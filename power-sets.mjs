import {ID} from "./appearance.mjs";
import {arrayRole,arrayType,effectPricing,powerPricing} from "./arrays.mjs";

export const SET_MODES = {bundle:"Power Set",linked:"Linked Power",array:"Array",dynamic:"Dynamic Array"};
export const DEVICE_FLAWS = {removable:"Removable",easilyRemovable:"Easily Removable"};
export const setIsArray = set => set.mode === "array" || set.mode === "dynamic";
export function groupingArrayCost(mode,highest,options) {
  if (!options) return 0;
  const alternates = options - 1;
  return mode === "dynamic" ? highest + 1 + 2*alternates : highest + alternates;
}

export function deviceDiscount(subtotal,flaw) {
  if (!flaw || !Object.hasOwn(DEVICE_FLAWS,flaw.type) || subtotal <= 0) return 0;
  const round = flaw.rounding === "heroLab" ? Math.round : Math.ceil;
  return Math.min(subtotal-1,round(subtotal/5)*(flaw.type === "easilyRemovable" ? 2 : 1));
}
const safeId = id => typeof id === "string" && /^[a-zA-Z0-9-]+$/.test(id);
const sum = values => values.reduce((total,value) => total+value,0);
const isPermanent = item => item.system.duree === "permanent";
const pendingChanges = new WeakMap();

export function serializePowerSetChange(actor, task) {
  const current = (pendingChanges.get(actor) ?? Promise.resolve()).catch(() => {}).then(task);
  pendingChanges.set(actor,current);
  return current.finally(() => {
    if (pendingChanges.get(actor) === current) pendingChanges.delete(actor);
  });
}

export function canTogglePower(item) {
  return !isPermanent(item) && Object.keys(item.system.listEffectsVariantes ?? {}).length > 0;
}

export function readPowerSets(actor) {
  return new Map(Object.entries(actor.getFlag(ID,"powerSets") ?? {})
    .filter(([id,set]) => safeId(id) && id.startsWith("set-") && set && Object.hasOwn(SET_MODES,set.mode))
    .map(([id,set]) => [id,{...set,members:Array.isArray(set.members) ? set.members : []}]));
}

export function powerSetTree(actor, records = readPowerSets(actor)) {
  const powers = new Map(actor.items.filter(item => item.type === "pouvoir" && !item.system.link &&
    arrayRole(item) === "base" && arrayType(item) === "none").map(item => [item.id,item]));
  const nodes = new Map([...powers].map(([id,item]) => [id,{id,item,name:item.name}]));
  for (const [id,set] of records) nodes.set(id,{...set,id,children:[]});
  const parents = new Map();
  for (const [id,set] of records) {
    for (const member of set.members) {
      const child = nodes.get(member);
      if (!child || member === id || parents.has(member)) continue;
      let ancestor = parents.get(id);
      while (ancestor && ancestor.id !== member) ancestor = parents.get(ancestor.id);
      if (ancestor || (child.children && (setIsArray(set) && setIsArray(child) || set.mode === "linked"))) continue;
      parents.set(member,nodes.get(id));
      nodes.get(id).children.push(child);
    }
  }

  const uses = new Map();
  function applyDeviceFlaw(node,subtotal) {
    node.subtotal = subtotal;
    node.discount = deviceDiscount(subtotal,node.flaw);
    node.paid = node.cost = subtotal-node.discount;
  }
  function price(node) {
    if (!node.children) {
      node.leaves = [node.item];
      node.paid = node.cost = effectPricing(node.item).cost;
      return;
    }
    for (const child of node.children) price(child);
    node.leaves = node.children.flatMap(child => child.leaves);
    if (!setIsArray(node)) {
      applyDeviceFlaw(node,sum(node.children.map(child => child.paid)));
      return;
    }
    const [highest] = node.children.slice().sort((a,b) => b.cost-a.cost);
    const primary = node.children.find(option => option.id === node.primary) ?? highest;
    node.budget = Math.max(node.limit || 0,highest?.cost || 0);
    node.used = 0;
    node.activeOption = node.children.find(option => option.id === node.selected) ?? primary;
    for (const option of node.children) {
      option.isPrimary = option === primary;
      option.array = node;
      option.validOption = option.cost > 0 && option.cost <= node.budget && option.leaves.every(item => !isPermanent(item)) &&
        (!option.children || !hasArray(option));
      option.maxRank = option.item?.system.cout?.rang ?? 0;
      const saved = node.ranks?.[option.id];
      const ceiling = option.maxRank || 1;
      option.allocation = node.mode === "dynamic" && option.validOption && Number.isSafeInteger(saved) && saved > 0 ?
        Math.min(ceiling,saved) : 0;
      option.allocated = option.allocation ? (option.maxRank ?
        effectPricing(option.item,option.allocation).cost : option.cost) : 0;
      node.used += option.allocated;
    }
    for (const option of node.children) {
      option.available = option.validOption && (node.mode === "dynamic" ?
        option.allocation > 0 && node.used <= node.budget : option === node.activeOption);
      for (const item of option.leaves) uses.set(item.id,{array:node,option,available:option.available});
    }
    applyDeviceFlaw(node,groupingArrayCost(node.mode,highest?.cost ?? 0,node.children.length));
  }
  const roots = [...nodes.values()].filter(node => node.children && !parents.has(node.id));
  for (const root of roots) price(root);
  return {nodes,parents,roots,uses,records};
}

function hasArray(node) {
  return node.children && (setIsArray(node) || node.children.some(hasArray));
}

export function validatePowerSets(actor, records) {
  const tree = powerSetTree(actor,records);
  for (const [id,set] of records) {
    const node = tree.nodes.get(id);
    if (node.children.length !== set.members.length) {
      throw new Error("Choose powers or sets that are available and do not create a circular group.");
    }
    if (setIsArray(set) && node.children.some(option => option.leaves.some(isPermanent) || hasArray(option))) {
      throw new Error("An array option must contain switchable effects and cannot contain another array.");
    }
  }
  return tree;
}

export function linkedSetAction(actor, node) {
  if (node?.mode !== "linked" || node.leaves.length !== 2) return;
  const memberIds = new Set(node.leaves.map(item => item.id));
  const attacks = Object.values(actor.system.attaque ?? {}).filter(attack =>
    isGroupingAction(attack) && memberIds.has(attack.links?.pwr));
  return node.actionId ? attacks.find(attack => attack._id === node.actionId) : attacks.length === 1 ? attacks[0] : undefined;
}

export function isGroupingAction(attack) {
  return (attack.isDmg && attack.isAffliction) ||
    ((attack.isDmg || attack.isAffliction) && Boolean(attack.mm3csSecondary));
}

export function setAllowsUse(actor, tree, powerId, actionId) {
  const use = tree.uses.get(powerId);
  if (use && (!use.option.validOption || (use.array.mode === "dynamic" && !use.available))) return false;
  const parent = tree.parents.get(powerId);
  return parent?.mode !== "linked" || !!actionId && linkedSetAction(actor,parent)?._id === actionId;
}

export function managedSetItems(tree) {
  return new Set([...tree.parents.keys()].filter(id => tree.nodes.get(id).item));
}

export function currentPowerSets(tree) {
  return new Map([...tree.records].map(([id,record]) => [id,{...record,members:tree.nodes.get(id).children.map(child => child.id)}]));
}

export function setPowerPoints(tree, powers, nativePrice) {
  const managed = managedSetItems(tree);
  return sum(tree.roots.map(node => node.paid)) +
    sum(powers.filter(item => !managed.has(item.id)).map(item => nativePrice(item).paid));
}

// Publish the grouping total to the same derived PP fields the native sheet reads.
export function installGroupingPowerPoints(model,asset = false) {
  const prepare = model?.prototype.prepareDerivedData;
  if (typeof prepare !== "function") return;
  model.prototype.prepareDerivedData = function (...args) {
    const result = prepare.apply(this,args);
    const actor = this.parent;
    if (!actor?.getFlag(ID,"powerSets")) return result;
    const tree = powerSetTree(actor);
    if (!tree.roots.length) return result;
    const points = setPowerPoints(tree,actor.items.filter(item => item.type === "pouvoir"),powerPricing);
    const ledger = asset ? this.cout : this.pp;
    const powersKey = asset ? "pouvoir" : "pouvoirs";
    const spentKey = asset ? "total" : "used";
    const spent = ledger[spentKey] - ledger[powersKey] + points;
    Object.defineProperties(ledger,{[powersKey]:{value:points},[spentKey]:{value:spent}});
    return result;
  };
}

export function bundleToggles(node) {
  if (node.mode !== "bundle") return [];
  return node.children.flatMap(child => child.item ? [child.item] : bundleToggles(child)).filter(canTogglePower);
}

export async function togglePowerBundle(actor, id) {
  const tree = powerSetTree(actor);
  const node = tree.nodes.get(id);
  if (!node?.children) return;
  const members = bundleToggles(node).filter(item => !tree.uses.has(item.id));
  const enable = members.some(item => !item.system.activate);
  const updates = members.filter(item => !!item.system.activate !== enable).map(item => ({_id:item.id,"system.activate":enable}));
  if (updates.length) await actor.updateEmbeddedDocuments("Item",updates);
}

export function setArrayState(tree, id, optionId, rank) {
  const array = tree.nodes.get(id);
  const option = array?.children?.find(child => child.id === optionId);
  if (!option?.validOption) throw new Error("This option needs switchable effects within the array pool.");
  if (array.mode === "array") return {...tree.records.get(id),selected:optionId};
  if (!Number.isSafeInteger(rank) || rank < 0 || rank > (option.maxRank || 1)) {
    throw new Error("Enter an active rank within the purchased ranks.");
  }
  const ranks = {...array.ranks,[optionId]:rank};
  const used = array.used-option.allocated + (rank ? (option.maxRank ?
    effectPricing(option.item,rank).cost : option.cost) : 0);
  if (used > array.budget && used >= array.used) throw new Error("That allocation exceeds the array's PP pool.");
  return {...tree.records.get(id),ranks};
}

// Only powers whose rank changes need the system's rank-at-use field. The set owns the shared pool.
export async function applyPowerSetState(actor, previous, next, changes) {
  const itemUpdates = [];
  const restore = [];
  const patch = {};
  const path = "flags."+ID+".powerSets.";
  for (const [id,set] of changes) {
    if (set) {
      const obsoleteRanks = Object.keys(previous.records.get(id)?.ranks ?? {})
        .filter(member => !Object.hasOwn(set.ranks ?? {},member));
      patch[path+id] = obsoleteRanks.length ? {...set,ranks:{...set.ranks,
        ...Object.fromEntries(obsoleteRanks.map(member => ["-="+member,null]))}} : set;
    }
    else patch[path+"-="+id] = null;
  }
  const ids = new Set([...previous.uses.keys(),...next.uses.keys()]);
  const persistedRanks = ids.size ? actor.toObject().system.pwr : undefined;
  for (const itemId of ids) {
    const item = actor.items.get(itemId);
    if (!item) continue;
    const before = previous.uses.get(itemId);
    const after = next.uses.get(itemId);
    const wasRanked = item.getFlag(ID,"powerSetRanked");
    const ranked = after?.array.mode === "dynamic" && after.option.item === item && after.option.maxRank > 0;
    const activePath = "flags."+ID+".beforePowerSetActive";
    const rankedPath = "flags."+ID+".powerSetRanked";
    const original = item.getFlag(ID,"beforePowerSetActive");
    const update = {_id:itemId};
    const undo = {_id:itemId};
    const active = after?.available ?? original ?? before?.available ?? item.system.activate;
    if (!isPermanent(item) && !!item.system.activate !== !!active) {
      update["system.activate"] = !!active;
      undo["system.activate"] = !!item.system.activate;
    }
    if (after && original === undefined) {
      update[activePath] = !!item.system.activate;
      undo["flags."+ID+".-=beforePowerSetActive"] = null;
    } else if (!after && original !== undefined) {
      update["flags."+ID+".-=beforePowerSetActive"] = null;
      undo[activePath] = original;
    }
    const activeRank = ranked && after.available ? after.option.allocation : 0;
    if (ranked) {
      if (!wasRanked || persistedRanks?.[itemId]?.cout?.rang !== activeRank) {
        patch["system.pwr."+itemId+".cout.rang"] = activeRank;
      }
    } else if (wasRanked) patch["system.pwr.-="+itemId] = null;
    if (ranked && !wasRanked) {
      update["system.special"] = "dynamique";
      update[rankedPath] = true;
      undo["system.special"] = item.system.special;
      undo["flags."+ID+".-=powerSetRanked"] = null;
    } else if (!ranked && wasRanked) {
      update["system.special"] = "standard";
      update["flags."+ID+".-=powerSetRanked"] = null;
      undo["system.special"] = item.system.special;
      undo[rankedPath] = true;
    }
    if (Object.keys(update).length > 1) {
      itemUpdates.push(update);
      restore.push(undo);
    }
  }
  try {
    if (itemUpdates.length) await actor.updateEmbeddedDocuments("Item",itemUpdates);
    if (Object.keys(patch).length) await actor.update(patch);
  } catch (error) {
    if (restore.length) {
      try {
        await actor.updateEmbeddedDocuments("Item",restore);
      } catch (rollback) {
        throw new AggregateError([error,rollback],"The grouping change and its rollback both failed. Reopen the sheet to verify activation.");
      }
    }
    throw error;
  }
}

export function refreshPowerSets(item, changed, options, userId) {
  const actor = item.actor;
  if (options?.mm3csHeroLabImport || item.type !== "pouvoir" || !actor || userId !== game.user.id ||
      !Object.keys(actor.getFlag(ID,"powerSets") ?? {}).length) return;
  const expanded = changed && foundry.utils.expandObject(changed);
  const priced = !changed || ["cout","extras","defauts","duree"].some(key => Object.hasOwn(expanded.system ?? {},key)) ||
    Object.hasOwn(expanded.flags?.[ID] ?? {},"useMiscPP");
  if (!priced) return;
  void serializePowerSetChange(actor,async () => {
    const tree = powerSetTree(actor);
    if (changed && !tree.uses.has(item.id)) return;
    const changes = [];
    if (!changed) {
      for (const [id,record] of tree.records) {
        if (record.members.includes(item.id)) changes.push([id,{...record,members:record.members.filter(member => member !== item.id),
          ranks:Object.fromEntries(Object.entries(record.ranks ?? {}).filter(([member]) => member !== item.id))}]);
      }
      if (item.getFlag(ID,"powerSetRanked") && actor.toObject().system.pwr?.[item.id]) {
        await actor.update({["system.pwr.-="+item.id]:null});
      }
    }
    await applyPowerSetState(actor,tree,tree,changes);
  }).catch(error => ui.notifications.error(error.message));
}
