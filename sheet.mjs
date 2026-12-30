import {actionConfiguration,animationEditor,AUTOMATIONS} from "./resistance.mjs";
import {rollStd, speedCalc} from "/systems/mutants-and-masterminds-3e/module/helpers/common.mjs";
import {PersonnageActorSheet} from "/systems/mutants-and-masterminds-3e/module/sheets/personnage-actor-sheet.mjs";
import {editAction} from "./action-editor.mjs";
import {ID,PALETTES,THEMES,actorAppearance,showActorPortrait} from "./appearance.mjs";
import {generateActions,powerProfile} from "./action-generation.mjs";
import {attackRange,characterAttackBonus} from "./attack-bonus.mjs";
import {actionPowerLevelWarning,powerLevelWarnings,overLimitDefenses} from "./power-level.mjs";
import {powerPricing} from "./arrays.mjs";
import {expandOrOpen} from "./expand-or-open.mjs";
import {closeDeletedTokenSheets,guardTokenSheet} from "./token-sheet-lifecycle.mjs";
import {DEVICE_FLAWS,SET_MODES,bundleToggles,canTogglePower,linkedSetAction,managedSetItems,powerSetTree,refreshPowerSets,
  installGroupingPowerPoints,serializePowerSetChange,setAllowsUse,setIsArray,setPowerPoints,togglePowerBundle} from "./power-sets.mjs";
import {changePowerSetOption,editPowerSet,movePowerSetMember,removePowerSet} from "./power-set-editor.mjs";
import {addNumberSteppers} from "./number-steppers.mjs";
import {saveActiveEditors,withTextEditorLayout} from "./text-editors.mjs";
import {POWER_EFFECTS} from "./power-effects.mjs";
import {equipmentAssetRows,linkEquipmentAsset,resolveEquipmentAsset,unlinkEquipmentAsset} from "./equipment-assets.mjs";
import {openHeroLabImport} from "./hero-lab-import.mjs";
export {ID} from "./appearance.mjs";
const SYSTEM = "mutants-and-masterminds-3e";
const POWER_SET_DRAG = "application/x-mm3cs-power-set";
const CHARACTER_TYPES = ["Hero","Villain","Minion"];
const ABILITIES = {force:"STR", endurance:"STA", agilite:"AGL", dexterite:"DEX", combativite:"FGT", intelligence:"INT", sensibilite:"AWE", presence:"PRE"};
const SHORT = {for:"STR", end:"STA", agi:"AGL", dex:"DEX", cbt:"FGT", int:"INT", sns:"AWE", prs:"PRE"};
const COMBAT_SKILLS = new Set(["combatcontact","combatdistance"]);
const SPECIALTY_TYPES = [...COMBAT_SKILLS,"expertise"];
const TRAINED = new Set([...COMBAT_SKILLS,"expertise","investigation","habilete","technologie","soins","vehicules"]);
const BASIC_ATTACKS = {
  mm3csUnarmed0001:{name:"Unarmed",ability:"combativite",skill:"combatcontact",range:"Close",defense:"parade",
    aliases:/^(unarmed(?: attack)?|(?:à )?mains? nues?)$/i},
  mm3csThrow000001:{name:"Throw",ability:"dexterite",skill:"combatdistance",range:"Ranged",defense:"esquive",
    aliases:/^(throw(?: attack)?|lancer)$/i}
};
const ITEM_TYPES = {pouvoir:"Power", talent:"Advantage", equipement:"Equipment"};
const MANEUVERS = [
  ["attaqueoutrance","All-out Attack","attaque","defense","Attack ↑ · Defense ↓"],
  ["attaquedefensive","Defensive Attack","defense","attaque","Defense ↑ · Attack ↓"],
  ["attaquepuissance","Power Attack","effet","attaque","Effect ↑ · Attack ↓"],
  ["attaqueprecision","Accurate Attack","attaque","effet","Attack ↑ · Effect ↓"]
];
const LIMIT_FIELDS = {attaque:"atk", defense:"def", effet:"eff"};
const FIELD_LABELS = {taille:"Height", poids:"Weight", age:"Age", genre:"Gender", cheveux:"Hair", yeux:"Eyes"};
const AREA_SHAPES = {
  burst:"Burst", explosion:"Burst", cloud:"Cloud", nuage:"Cloud", cylinder:"Cylinder", cylindre:"Cylinder",
  line:"Line", ligne:"Line", cone:"Cone", perception:"Perception", shape:"Shape"
};
const AREA_WORD = /\b(?:area|zone)\b/i;
const SHAPE_WORD = "burst|explosion|cloud|nuage|cylinder|cylindre|line|ligne|c[oô]ne|perception|shape";
const AREA_PHRASE = "(?:\\b("+SHAPE_WORD+")\\s+(?:area|zone)\\b|\\b(?:area|zone)\\s*[:(–-]?\\s*("+SHAPE_WORD+")\\b\\)?)";
const AREA_PREFIX = new RegExp("^"+AREA_PHRASE+"\\s*[:–-]?\\s*","i");
const AREA_DESCRIPTION = new RegExp(AREA_PHRASE,"i");
const sig = n => Number.isFinite(n) ? (n >= 0 ? "+" : "") + n : "—";
const entries = o => Object.entries(o ?? {});
const local = (key, fallback) => key ? game.i18n.localize(key) : fallback;
const plain = html => {
  const node = document.createElement("template");
  node.innerHTML = html ?? "";
  return node.content.textContent.trim();
};

function matchesBasicAttack(attack, id, basic) {
  return attack._id === id || basic.aliases.test((attack.label ?? "").trim());
}

function combatSkillType(actor, attack) {
  if (attack.settings?.noatk || attack.area?.has) return null;
  const basic = entries(BASIC_ATTACKS).find(([id,definition]) => matchesBasicAttack(attack,id,definition));
  if (basic) return basic[1].skill;
  return attackRange(actor,attack) === "distance" ? "combatdistance" : "combatcontact";
}

function scoreAdjustments(actor, trait, subtotal, total, situational = []) {
  if (!Number.isFinite(total)) return [];
  const ranks = entries(trait.ranks).reduce((sum,[id,multiplier]) => {
    const item = actor.items.get(id);
    if (!item) return sum;
    const {special,cout,rang} = item.system;
    const rank = special === "dynamique" ? cout?.rangDyn : cout?.rang ?? rang ?? 1;
    return sum + (Number(rank) || 0)*multiplier;
  },0);
  const parts = [["Effect bonuses",trait.bonuses ?? 0],["Effect ranks",ranks],...situational];
  const balance = total - subtotal - parts.reduce((sum,[,amount]) => sum + amount,0);
  return [...parts,["Conditions or overrides",balance]].filter(([,amount]) => amount)
    .map(([label,amount]) => ({label,amount:sig(amount)}));
}

function scoreMisc(notes, noteKey, path, value) {
  return {miscPath:path,misc:value ?? 0,miscNoteKey:noteKey,miscNote:notes[noteKey]};
}

export function skillRows(actor, unlocked) {
  const system = actor.system;
  const miscNotes = actor.getFlag(ID,"scoreMiscNotes") ?? {};
  const savedAttacks = entries(system.attaque);
  const combatAttacks = unlocked ? savedAttacks.flatMap(([index,attack]) => {
    const type = combatSkillType(actor,attack);
    if (!type) return [];
    const power = actor.items.get(attack.links?.pwr);
    const name = attack.label || "Unnamed attack";
    const label = power && power.name !== name ? power.name+" · "+name : name;
    return [{index,type,label,skillId:attack.links?.skill}];
  }) : [];
  if (unlocked) {
    for (const [id,basic] of entries(BASIC_ATTACKS)) {
      if (id !== "mm3csUnarmed0001") continue;
      if (savedAttacks.some(([,attack]) => matchesBasicAttack(attack,id,basic))) continue;
      combatAttacks.push({index:id,type:basic.skill,label:basic.name});
    }
    combatAttacks.sort((a,b) => a.label.localeCompare(b.label));
  }
  return entries(CONFIG.MM3.competences).flatMap(([key, label]) => {
    const data = system.competence?.[key];
    if (key === "new" && !entries(data?.list).length) return [];
    const name = key === "new" ? "Custom Skill" : local(label, key);
    const config = CONFIG.MM3.LIST.DataCompetences[key];
    const variants = entries(data?.list);
    return (variants.length ? variants : [[null, data?.modele ?? data ?? {}]]).map(([index, skill]) => {
      const abilityCode = skill.car || config?.car;
      const ability = SHORT[abilityCode] ?? ABILITIES[abilityCode] ?? "—";
      const mod = skill.carac ?? entries(ABILITIES).find(([, abbreviation]) => abbreviation === ability)?.[0];
      const abilityMod = typeof mod === "string" ? system.caracteristique?.[mod]?.total : mod;
      const ranks = Number(skill.rang ?? 0);
      const disabled = (TRAINED.has(key) && ranks < 1) || (!!data?.list && !variants.length);
      const path = "system.competence." + key;
      const specialtyPath = index === null ? "" : path + ".list." + index;
      const scorePath = specialtyPath || (data && !data.list ? path : "");
      const compatible = index === null ? [] : combatAttacks.filter(attack => attack.type === key);
      const displayName = skill.label ? (key === "new" ? skill.label : name+": "+skill.label) : name;
      const rawTotal = skill.total ?? abilityMod;
      const misc = scorePath ? scoreMisc(miscNotes,"skill_"+key+(index ? "_"+index : ""),scorePath+".autre",skill.autre) : {};
      return {name:displayName, ability, mod:sig(abilityMod), ranks,
        score:rawTotal, total:disabled ? "—" : sig(rawTotal), disabled,
        rankPath:scorePath && scorePath+".rang", ...misc,
        adjustments:unlocked && scorePath && scoreAdjustments(actor,data,ranks+(abilityMod ?? 0)+misc.misc,rawTotal),
        namePath:specialtyPath && specialtyPath + ".label", skillLabel:skill.label, family:name, key,index,
        linkOptions:disabled ? [] : compatible.filter(attack => !attack.skillId),
        linkedAttacks:compatible.filter(attack => skill._id && attack.skillId === skill._id)};
    });
  }).sort((a,b) => a.name.localeCompare(b.name));
}

function descriptorText(raw) {
  return (typeof raw === "string" ? [raw] : Object.values(raw ?? {}))
    .map(value => typeof value === "string" ? value : value?.label ?? value?.name).filter(Boolean).join(", ");
}

function linkedActionDraft(node) {
  if (node?.mode !== "linked" || node.leaves.length !== 2) return;
  const effects = node.leaves.map(item => ({item,profile:powerProfile(item)}));
  const damage = effects.find(({profile}) => profile?.effect === "damage");
  const affliction = effects.find(({profile}) => profile?.effect === "affliction");
  const secondary = effects.find(({profile}) => !profile);
  const primary = damage ?? affliction;
  if (primary && secondary && actionConfiguration()) {
    const {rank,range,area} = primary.profile;
    const noAttack = !!area || range === "perception";
    return {label:node.name,isDmg:!!damage,isAffliction:!!affliction,links:{pwr:primary.item.id},
      settings:{noatk:noAttack,nocrit:noAttack},area:{has:!!area},
      save:{passive:{type:range === "contact" ? "parade" : "esquive"},[damage ? "dmg" : "affliction"]:{effet:rank}},
      mm3csSecondary:{name:secondary.item.name,resistance:"volonte",notes:""}};
  }
  if (!damage || !affliction || damage.profile.range !== affliction.profile.range || damage.profile.area !== affliction.profile.area) return;
  const {range,area} = damage.profile;
  const close = range === "contact";
  const noAttack = !!area || range === "perception";
  return {label:node.name,isDmg:true,isAffliction:true,links:{pwr:damage.item.id},
    settings:{noatk:noAttack,nocrit:noAttack},area:{has:!!area},
    save:{passive:{type:close ? "parade" : "esquive"},
      dmg:{effet:damage.profile.rank},affliction:{effet:affliction.profile.rank}}};
}

// Allocation is a power rank, independent of any bonuses on a linked Action.
function dynamicRanks(item,tree) {
  const purchased = Number(item.system.cout?.rang);
  if (!(purchased > 0) || !Number.isFinite(purchased)) return;
  const use = tree?.uses.get(item.id);
  let active;
  if (use?.array.mode === "dynamic") {
    // A compound option switches all its members together, at their full ranks.
    active = !use.available ? 0 : use.option.item === item ? use.option.allocation : purchased;
  } else if (item.system.special === "dynamique") {
    const saved = item.actor?.system.pwr?.[item.id]?.cout?.rang ?? item.system.cout?.rangDyn;
    active = Math.min(purchased,Math.max(0,Number(saved) || 0));
  } else return;
  return {active,purchased,label:active+"/"+purchased};
}

export function powerRows(actor, powers, attacks, tree = powerSetTree(actor), opened = new Set()) {
  const pricing = new Map(powers.map(item => [item.id,powerPricing(item)]));
  const members = new Map();
  for (const item of powers) {
    const parent = pricing.get(item.id).linkedBase;
    if (!parent || !pricing.has(parent.id)) continue;
    if (!members.has(parent.id)) members.set(parent.id,[]);
    members.get(parent.id).push(item);
  }
  function row(item) {
    const {type,isMember,missingBase,incompatible,overBudget,budget,poolOnly,isPrimary} = pricing.get(item.id);
    const children = (members.get(item.id) ?? []).map(row);
    const actions = attacks.filter(attack => attack.powerId === item.id);
    const action = actions[0];
    const range = local(CONFIG.MM3.pouvoirs?.portees?.[item.system.portee], item.system.portee);
    const effect = plain(item.system.effetsprincipaux) || action?.effect;
    const explicitlyLinked = Object.values(item.system.extras ?? {}).some(extra =>
      /^(linked|lie|lié)$/i.test(String(extra?.label ?? extra?.name ?? "").trim()));
    const rank = action?.rank ?? item.system.cout?.rang;
    const ranks = dynamicRanks(item,tree);
    const summary = ranks
      ? [effect?.replace(/\s+(\d+)$/, (suffix,n) =>
          Number(n) === ranks.purchased || Number(n) === ranks.active ? "" : suffix),ranks.label].filter(Boolean).join(" ")
      : effect ? [effect, Number.isFinite(Number(rank)) && !/\d/.test(effect) ? rank : ""].filter(Boolean).join(" ") : "";
    const disabled = !setAllowsUse(actor,tree,item.id);
    const nativeToggle = canTogglePower(item);
    const actionCode = item.system.action;
    const rollable = !!actionCode && actionCode !== "aucune" && (!nativeToggle || actionCode !== "libre");
    const uses = disabled ? [] : actions.length ? actions : rollable && !poolOnly && item.system.duree !== "permanent" &&
      (item.system.special !== "dynamique" || actor.system.pwr?.[item.id]?.cout) ? [{id:item.id}] : [];
    const arrayBadge = !isMember && type !== "none" ? (type === "dynamic" ? "Dynamic Array" : "Array") : "";
    const canToggle = !tree.uses.has(item.id) && tree.parents.get(item.id)?.mode !== "linked" && nativeToggle;
    const warning = missingBase ? "Choose an array base to apply the alternate effect discount." :
      incompatible ? "This Dynamic Effect needs a Dynamic array." : overBudget ? `Effect exceeds the ${budget} PP array limit.` : "";
    return {id:item.id, name:item.name, summary, ranks, children, uses,canToggle,active:!!item.system.activate,isPrimary,
      badge:arrayBadge || (action?.linked || explicitlyLinked || item.getFlag(ID,"linkedPower") ? "Linked" : ""),
      warning,
      descriptors:descriptorText(item.system.descripteurs),
      text:[range, plain(item.system.effets), plain(item.system.notes)].filter(Boolean).join(" · ")};
  }
  function group(node) {
    const option = node.array && {
      parent:node.array.id, valid:node.validOption, active:node.available, primary:node.isPrimary,
      badge:node.isPrimary ? "Primary" : "Alternate",
      cost:node.cost, dynamic:node.array.mode === "dynamic", allocated:node.allocated,
      mechanical:node.leaves.some(item => [...(item.effects ?? [])].some(effect => effect.changes.length))
    };
    if (node.item) {
      const result = row(node.item);
      if (option) option.showSelection = option.mechanical || !result.uses.length;
      return {...result,option};
    }
    const action = linkedSetAction(actor,node);
    const linked = attacks.find(attack => attack.id === action?._id);
    const uses = linked && (!option || (option.valid && (!option.dynamic || option.active))) ? [linked] : [];
    if (option) option.showSelection = option.mechanical || !uses.length;
    const toggles = bundleToggles(node).filter(item => !tree.uses.has(item.id));
    const active = toggles.length > 0 && toggles.every(item => item.system.activate);
    const mixed = !active && toggles.some(item => item.system.activate);
    const array = setIsArray(node);
    return {id:node.id,name:node.name,set:true,open:opened.has(node.id),badge:SET_MODES[node.mode],option,uses,
      subtotal:node.paid,deviceFlaw:node.flaw ? {name:DEVICE_FLAWS[node.flaw.type],before:node.subtotal,discount:node.discount} : null,
      array,budget:node.budget,dynamic:node.mode === "dynamic",used:node.used,
      remaining:Math.max(0,node.budget-node.used),overAllocated:node.used > node.budget,
      children:node.children.map(group),canToggle:toggles.length > 0,active,mixed,
      canConfigureAction:!!action || !!linkedActionDraft(node),needsAction:node.mode === "linked" && !action};
  }
  const managed = managedSetItems(tree);
  return [...tree.roots.map(group),...powers.filter(item => !managed.has(item.id) &&
    !pricing.has(pricing.get(item.id).linkedBase?.id)).map(row)];
}

export async function usePower(control, event) {
  const row = control.closest(".mm3cs-power-entry");
  const rolls = [...row.querySelectorAll(":scope > .mm3cs-power-dispatch > a")];
  let roll = rolls[0];
  if (rolls.length > 1) {
    const escape = foundry.utils.escapeHTML;
    const choices = rolls.map((link,index) => `<option value="${index}">${escape(link.dataset.name)}</option>`).join("");
    const index = await foundry.applications.api.DialogV2.prompt({
      window:{title:"Choose Action"},
      content:`<label>Action <select name="action">${choices}</select></label>`,
      modal:true,rejectClose:false,
      ok:{label:"Use Action",callback:(_event,button) => Number(button.form.elements.action.value)}
    });
    if (index === null) return;
    roll = rolls[index];
  }
  if (!roll?.isConnected) return;
  // The system and Automations & Animations both listen for clicks on the original roll markup.
  roll.dispatchEvent(new MouseEvent("click",{
    bubbles:true,cancelable:true,altKey:event.altKey,shiftKey:event.shiftKey
  }));
}

function basicAttackScore(actor, basic, attack) {
  const data = attack ?? {mm3csRange:basic.range === "Close" ? "contact" : "distance"};
  return {score:characterAttackBonus(actor,data),skillId:data.links?.skill ?? ""};
}

function newBasicAttack(actor, id, basic, skillId = "") {
  const index = Math.max(0,...Object.keys(actor.system.attaque ?? {}).map(Number).filter(Number.isFinite))+1;
  const attack = foundry.utils.deepClone(CONFIG.MM3.StdAtk);
  Object.assign(attack,{
    _id:id,label:basic.name,isDmg:true,type:skillId ? basic.skill : "other",
    attaque:basicAttackScore(actor,basic).score
  });
  Object.assign(attack.links,{ability:"force",skill:skillId});
  attack.save.passive.type = basic.defense;
  return {["system.attaque."+index]:attack};
}

function unlinkAttack(actor, index, attack, keepBonus) {
  const path = "system.attaque."+index;
  const patch = {[path+".links.skill"]:""};
  if (Object.hasOwn(BASIC_ATTACKS,attack._id)) {
    patch[path+".type"] = "other";
    patch[path+".attaque"] = basicAttackScore(actor,BASIC_ATTACKS[attack._id]).score;
  } else if (keepBonus) {
    patch[path+".attaque"] = attack.attaque ?? 0;
  }
  return patch;
}

function areaShapeName(value) {
  const key = String(value ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  return Object.hasOwn(AREA_SHAPES,key) ? AREA_SHAPES[key] : undefined;
}

function configuredAreaShape(record) {
  if (record?.mode !== "configure") return undefined;
  const macroId = record.storage === "macro" && /^Macro\.([^.]+)$/.exec(record.macro ?? "")?.[1];
  if (!macroId) return areaShapeName(record.config?.shape);
  const macro = game.macros?.get(macroId);
  if (macro?.canExecute) return areaShapeName(macro.flags?.[AUTOMATIONS]?.animation?.config?.shape);
}

function actionArea(actor, power, attack, description) {
  const extras = Object.values(power?.system.extras ?? {}).map(extra => extra?.name ?? extra?.label ?? extra);
  const storedShape = attack?.area?.has === false ? undefined : attack?.area?.type;
  const sources = [...extras,description,plain(attack?.text),storedShape];
  const specified = areaShapeName(storedShape) ?? sources.map(source => {
    const match = AREA_DESCRIPTION.exec(source ?? "");
    return match && areaShapeName(match[1] ?? match[2]);
  }).find(Boolean);
  if (specified) return specified+" Area";
  if (!attack?.area?.has && !sources.some(source => AREA_WORD.test(source ?? ""))) return "—";
  const shape = extras.map(areaShapeName).find(Boolean)
    ?? configuredAreaShape(actor.flags?.[AUTOMATIONS]?.attackVisuals?.[attack?._id])
    ?? configuredAreaShape(power?.flags?.[AUTOMATIONS]?.visual);
  return shape ? shape+" Area" : "Area";
}

export function actionRows(actor, powers) {
  const strategy = actor.system.strategie?.total ?? {};
  const strategyAttack = strategy.attaque ?? 0;
  const strategyEffect = strategy.effet ?? 0;
  const canAnimate = actor.type === "personnage" && !!animationEditor();
  const basicRow = (id,basic,attack) => {
    const {score} = basicAttackScore(actor,basic,attack);
    return {id,name:basic.name,score,bonus:sig(score+strategyAttack),
      rank:actor.system.caracteristique?.force?.total ?? 0, effect:"Damage",area:"—",range:basic.range,
      crit:"20",attack:true,builtin:true,animateBasic:canAnimate,resisted:true,strategyAttack,strategyEffect};
  };
  const savedAttacks = entries(actor.system.attaque);
  const notes = actionConfiguration() ? actor.getFlag(ID,"actionNotes") : undefined;
  const gear = actor.getFlag(ID,"equipmentActions");
  const isCharacter = actor.type === "personnage";
  const attacks = savedAttacks.map(([, atk]) => {
    if (isCharacter && Object.hasOwn(BASIC_ATTACKS,atk._id)) return basicRow(atk._id,BASIC_ATTACKS[atk._id],atk);
    const powerId = atk.links?.pwr;
    const power = actor.items.get(powerId);
    const gearData = gear?.[atk._id];
    const rangeKey = power?.system.portee ?? gearData?.range;
    const effects = [atk.isDmg && "Damage", atk.isAffliction && "Affliction"].filter(Boolean);
    const description = plain(power?.system.effetsprincipaux) || plain(atk.text);
    const fallbackRange = isCharacter ? (attackRange(actor,atk) === "distance" ? "Ranged" : "Close") : atk.type === "combatcontact" ? "Close" : atk.type === "combatdistance" ? "Ranged" : "";
    const threshold = Number(atk.critique ?? 20);
    const ranks = effects.length === 2 ? [atk.save?.dmg?.effet,atk.save?.affliction?.effet].join(" / ") :
      !atk.links?.ability && !power && effects.length ? atk.save?.[atk.isDmg ? "dmg" : "affliction"]?.effet : atk.effet;
    const failureNotes = effects.length ? [] : (notes?.[atk._id] ?? []).flatMap((text,index) =>
      text ? [{degree:index+1,text}] : []);
    const score = isCharacter ? characterAttackBonus(actor,atk) : atk.attaque ?? 0;
    return {id:atk._id, name:atk.label, powerId, score,
      bonus:atk.settings?.noatk ? "—" : sig(Number(score) + Number(strategy.attaque ?? 0)),
      rank:ranks ?? atk.effet ?? power?.system.cout?.rang ?? "—",
      effect:actionConfiguration() && atk.mm3csSecondary ? [...effects,atk.mm3csSecondary.name].join(" + ") :
        effects.join(" + ") || (/^grab$/i.test((atk.label ?? "").trim()) ? "Grab" : description.replace(AREA_PREFIX,"")),
      area:actionArea(actor,power,atk,[description,gearData?.area].filter(Boolean).join(" ")),
      range:isCharacter && !atk.settings?.noatk ? fallbackRange : local(CONFIG.MM3.pouvoirs?.portees?.[rangeKey],rangeKey) || fallbackRange || "—",
      crit:atk.settings?.noatk || atk.settings?.nocrit ? "—" : threshold < 20 ? threshold + "–20" : "20",
      attack:true, configurable:true, linked:effects.length > 1 || !!(actionConfiguration() && atk.mm3csSecondary),
      resisted:effects.length > 0 || Number(atk.save?.other?.defense) > 0,
      noAttack:atk.settings?.noatk || rangeKey === "perception", strategyAttack, strategyEffect, failureNotes};
  });
  if (isCharacter) {
    for (const [id,basic] of entries(BASIC_ATTACKS)) {
      if (id !== "mm3csUnarmed0001" && !canAnimate) continue;
      if (!savedAttacks.some(([,attack]) => matchesBasicAttack(attack,id,basic))) attacks.push(basicRow(id,basic));
    }
  }
  const assigned = new Set(attacks.map(row => row.powerId));
  const standalone = powers.filter(item => !assigned.has(item.id) && String(item.system.action).toLowerCase() === "simple" &&
    !powerPricing(item).poolOnly)
    .map(item => {
      const description = plain(item.system.effetsprincipaux) || plain(item.system.effets);
      return {id:item.id, name:item.name, bonus:"—", rank:item.system.cout?.rang ?? "—", crit:"—",
        effect:description.replace(AREA_PREFIX,""),area:actionArea(actor,item,null,description),
        range:local(CONFIG.MM3.pouvoirs?.portees?.[item.system.portee], item.system.portee) || "—"};
    });
  return [...attacks, ...standalone];
}

export function maneuverRows(actor, advantages) {
  const bases = actor.toObject().system.strategie?.limite;
  return MANEUVERS.map(([key,name,up,down,hint]) => {
    const base = bases?.[key] ?? {};
    const effective = actor.system.strategie?.limite?.[key] ?? {};
    const identified = advantages.some(item => [name, key].some(label => label.toLowerCase() === item.name.trim().toLowerCase()));
    const normal = base[LIMIT_FIELDS[up]]?.base ?? 2;
    const max = identified ? 5 : effective[up] ?? normal;
    const active = actor.system.strategie?.[key]?.[up] ?? 0;
    return {key,name,up,down,hint,identified,base,effective,
      steps:Array.from({length:Math.min(20,Math.max(0,max))+1}, (_,value) => ({value,selected:value===active}))};
  });
}

export function enrichText(actor, content) {
  return foundry.applications.ux.TextEditor.enrichHTML(foundry.utils.cleanHTML(content ?? ""), {
    secrets:actor.isOwner, relativeTo:actor, rollData:actor.getRollData()
  });
}

export function movementRows(actor) {
  const automatic = game.settings.get(SYSTEM,"speedcalculate");
  const distanceUnit = game.settings.get(SYSTEM,"measuresystem") === "metric" ? "m" : "ft";
  return entries(actor.system.vitesse?.list).map(([key,value]) => ({
    key,name:value.label || local(CONFIG.MM3.vitesse?.[value.autotrade],key),
    rank:value.rang, distance:automatic ? speedCalc(Number(value.rang)) : value.round,
    distanceUnit,selected:value.selected,custom:!value.autotrade
  }));
}

const TRAVEL_SPEEDS = new Set(["speed","flight","swimming","burrowing","vitesse","vol","natation","fouissage"]);
const MOVEMENT_EFFECTS = new Set([...TRAVEL_SPEEDS,...POWER_EFFECTS.filter(effect => effect.type === "mouvement")
  .map(effect => effect.name.toLowerCase())]);

const movementName = value => String(value ?? "").trim().toLowerCase().replace(/\s+\d+$/,"");

export function movementPowerRows(powers,tree) {
  const distanceUnit = game.settings.get(SYSTEM,"measuresystem") === "metric" ? "m" : "ft";
  return powers.flatMap(item => {
    const {cout,type,effetsprincipaux} = item.system;
    const base = item.getFlag(ID,"baseEffect");
    const effect = [base,effetsprincipaux].map(movementName).find(name => MOVEMENT_EFFECTS.has(name));
    if (type !== "mouvement" && !effect) return [];
    const rank = Number(cout?.rang);
    if (!Number.isFinite(rank) || rank <= 0) return [];
    const ranks = tree && dynamicRanks(item,tree);
    const speed = ranks?.active ?? rank;
    const distance = speed > 0 && TRAVEL_SPEEDS.has(effect ?? movementName(item.name)) ? speedCalc(speed) : undefined;
    return [{id:item.id,name:item.name,effect,rank:ranks?.label ?? rank,ranks,distance,
      hasDistance:Number.isFinite(distance),distanceUnit}];
  });
}

export function characterMovementRows(actor,powers,tree) {
  const modes = movementRows(actor);
  const owned = movementPowerRows(powers,tree);
  // Match names first so a renamed power cannot take another power's exact match.
  // Retain the native mode key and selection without writing to system.vitesse.
  for (const field of ["name","effect"]) {
    for (const power of owned) {
      if (power.mode || !power[field]) continue;
      const name = movementName(power[field]);
      const matches = modes.filter(mode => !mode.power && movementName(mode.name) === name);
      const mode = matches.find(row => row.selected) ?? matches[0];
      if (!mode) continue;
      mode.power = power;
      power.mode = mode.key;
    }
  }
  return [...modes,...owned.filter(power => !power.mode).map(power => ({power}))];
}

export function sheetData(actor, editable, unlocked = false, opened = new Set()) {
  const s = actor.system;
  const powers = actor.items.filter(item => item.type === "pouvoir");
  const advantages = actor.items.filter(item => item.type === "talent");
  const actions = actionRows(actor,powers);
  const powerSets = powerSetTree(actor);
  for (const action of actions) {
    action.unavailable = !setAllowsUse(actor,powerSets,action.powerId ?? action.id,action.attack ? action.id : undefined);
    action.exceedsPowerLevel = actionPowerLevelWarning(actor,action);
  }
  const skills = skillRows(actor,unlocked);
  const pl = Number(s.puissance);
  for (const skill of skills) skill.exceedsPowerLevel = !skill.disabled && Number.isFinite(pl) && pl >= 0 && Number(skill.score) > pl+10;
  const excessiveDefenses = overLimitDefenses(actor);
  const minion = !!(actor.flags?.[AUTOMATIONS]?.minion ?? actor.getFlag(ID,"minion"));
  const characterType = minion ? "Minion" : actor.getFlag(ID,"characterType") === "Villain" ? "Villain" : "Hero";
  const token = actor.token ?? actor.prototypeToken;
  const pp = s.pp ?? {};
  const miscNotes = actor.getFlag(ID,"scoreMiscNotes") ?? {};
  const powerPoints = setPowerPoints(powerSets,powers,powerPricing);
  const totalSpent = pp.used === undefined ? undefined : pp.used - (pp.pouvoirs ?? 0) + powerPoints;
  return {editable, unlocked, ...actorAppearance(actor),
    name:actor.name, portrait:actor.img, token:token?.texture?.src, powerLevel:s.puissance,
    identity:s.identite, canSeeIdentity:game.user.isGM || actor.isOwner || !s.identite?.secret,
    characterType, characterTypes:CHARACTER_TYPES.map(type => ({type,selected:type===characterType})), gm:game.user.isGM,
    canSpendHeroPoints:editable && !minion, heroPoints:s.heroisme, bruises:s.blessure, initiative:sig(s.initiative?.total), initiativeTotal:s.initiative?.total,
    conditions:[...actor.statuses].map(id => ({id,label:local(CONFIG.statusEffects.find(status => status.id === id)?.name,id)})),
    abilities:entries(ABILITIES).map(([key,label]) => {
      const ability = s.caracteristique?.[key] ?? {};
      const misc = scoreMisc(miscNotes,"ability_"+key,"system.caracteristique."+key+".divers",ability.divers);
      return {key,label,rollName:local(CONFIG.MM3.caracteristiques?.[key],label),base:ability.absente ? "" : ability.base,
        value:ability.absente ? "—" : ability.total,absent:ability.absente,...misc,
        adjustments:unlocked && !ability.absente && scoreAdjustments(actor,ability,(ability.base ?? 0)+misc.misc,ability.total)};
    }),
    defenses:entries(CONFIG.MM3.defenses).map(([key,label]) => {
      const defense = s.defense?.[key] ?? {};
      const path = "system.defense."+key;
      const misc = scoreMisc(miscNotes,"defense_"+key,path+".divers",defense.divers);
      const ability = defense.carac ?? 0;
      const situational = [];
      if (unlocked && key === "robustesse") {
        const wounds = (s.blessure ?? 0) + (game.settings.get(SYSTEM,"stackeddmg") ? s.blessureNL ?? 0 : 0);
        situational.push(["Bruises",-wounds]);
      }
      if (key === "esquive" || key === "parade") situational.push(["Maneuvers",s.strategie?.total?.defense ?? 0]);
      return {label:local(label,key),value:defense.total,base:defense.base,ability,rankPath:path+".base",exceedsPowerLevel:excessiveDefenses.has(key),...misc,
        adjustments:unlocked && scoreAdjustments(actor,defense,(defense.base ?? 0)+ability+misc.misc,defense.total,situational)};
    }),
    actions, leftSkills:skills.slice(0,Math.ceil(skills.length/2)), rightSkills:skills.slice(Math.ceil(skills.length/2)),
    plWarnings:powerLevelWarnings(actor,skills,actions),
    specialtyTypes:SPECIALTY_TYPES.filter(key => s.competence?.[key]?.list && s.competence[key].modele)
      .map(key => ({key,label:local(CONFIG.MM3.competences[key],key)})),
    movement:characterMovementRows(actor,powers,powerSets),
    maneuvers:maneuverRows(actor,advantages), powers:powerRows(actor,powers,actions,powerSets,opened),
    advantages:advantages.map(item => ({id:item.id,name:item.name,rank:item.system.rang ?? 1,text:plain(item.system.description)})),
    equipment:actor.items.filter(item => item.type === "equipement").map(item => ({id:item.id,name:item.name,rank:item.system.cout,
      text:plain(item.system.description),assetCharge:item.getFlag(ID,"heroLabAssetCharge")})),
    languages:actor.getFlag(ID,"heroLab")?.languages?.join(", "),
    infoFields:entries(FIELD_LABELS).map(([key,label]) => ({key:key === "genre" && !(key in s) ? "sexe" : key,label}))
      .filter(({key}) => key in s).map(field => ({...field,value:s[field.key]})),
    description:s.description, origin:s.historique,
    complications:entries(s.complications).map(([key,value]) =>
      ({...value,key,descriptionPath:`system.complications.${key}.description`})),
    costs:[["Abilities",pp.caracteristiques],["Powers",powerPoints],["Advantages",pp.talents],["Skills",pp.competences],
      ["Defenses",pp.defenses],...(pp.divers ? [["Miscellaneous",pp.divers]] : []),["Total Spent",totalSpent]]
      .map(([label,value]) => ({label,value}))};
}

Hooks.once("init", () => {
  if (game.system.id !== SYSTEM) return;
  Hooks.on("deleteToken",closeDeletedTokenSheets);
  Hooks.on("updateItem",refreshPowerSets);
  Hooks.on("deleteItem",(item,options,userId) => refreshPowerSets(item,null,options,userId));

  const templates = foundry.applications.handlebars.loadTemplates({
    "mm3cs-skill-table":"modules/" + ID + "/templates/skills.hbs",
    "mm3cs-power":"modules/" + ID + "/templates/power.hbs",
    "mm3cs-score-misc":"modules/" + ID + "/templates/score-misc.hbs",
    "mm3cs-status-stepper":"modules/" + ID + "/templates/status-stepper.hbs"
  });

  class MM3CharacterSheet extends withTextEditorLayout(PersonnageActorSheet) {
    #unlocked = false;
    #showMisc = false;
    #preparingBasicAttack = false;
    #openedPowerSets = new Set();
    #editingPowerSet = false;
    #equipmentChanges = Promise.resolve();
    #counterChanges = Promise.resolve();

    get buildUnlocked() {
      return this.isEditable && this.#unlocked;
    }

    static get defaultOptions() {
      return foundry.utils.mergeObject(super.defaultOptions, {
        classes:["sheet","actor","mm3cs"], width:1030, height:740, submitOnChange:true, closeOnSubmit:false,
        template:"modules/" + ID + "/templates/character.hbs",
        tabs:[{navSelector:".mm3cs-tabs",contentSelector:".mm3cs-pages",initial:"main"}]
      });
    }

    async getData() {
      if (this.actor.limited && !game.user.isGM) return super.getData();
      await templates;
      const data = sheetData(this.actor,this.isEditable,this.buildUnlocked,this.#openedPowerSets);
      data.showMisc = this.buildUnlocked && this.#showMisc;
      data.equipmentAssets = await equipmentAssetRows(this.actor);
      const imported = this.actor.getFlag(ID,"heroLab");
      const linkedCharges = data.equipmentAssets.filter(asset => asset.available);
      data.equipment = data.equipment.filter(item => {
        const index = linkedCharges.findIndex(asset => asset.name === item.name &&
          (item.assetCharge || (imported && asset.cost === item.rank)));
        if (index === -1) return true;
        linkedCharges.splice(index,1);
        return false;
      });
      if (data.unlocked) {
        data.description = foundry.utils.cleanHTML(data.description ?? "");
        data.origin = foundry.utils.cleanHTML(data.origin ?? "");
        for (const row of data.complications) row.description = foundry.utils.cleanHTML(row.description ?? "");
        return data;
      }
      await Promise.all([
        enrichText(this.actor,data.description).then(html => { data.descriptionHTML = html; }),
        enrichText(this.actor,data.origin).then(html => { data.originHTML = html; }),
        ...data.complications.map(async row => { row.descriptionHTML = await enrichText(this.actor,row.description); })
      ]);
      return data;
    }

    async _onDrop(event) {
      if (!this.buildUnlocked) return;
      if (event.target.closest("[data-equipment-drop]")) {
        const data = foundry.applications.ux.TextEditor.getDragEventData(event);
        if (data?.type === "Actor") {
          const actor = this.actor;
          const canEdit = () => this.buildUnlocked && (!actor.isToken ||
            !!game.scenes.get(actor.token?.parent?.id)?.tokens.has(actor.token?.id));
          try {
            await this.#editEquipment(() => linkEquipmentAsset(actor,data.uuid,canEdit));
          } catch (error) {
            ui.notifications.warn(error.message);
          }
          return;
        }
      }
      return super._onDrop(event);
    }

    #editEquipment(change) {
      this.#equipmentChanges = this.#equipmentChanges.catch(() => {}).then(change);
      return this.#equipmentChanges;
    }

    activateListeners(html) {
      super.activateListeners(html);
      const root = html[0];
      guardTokenSheet(this,root);
      if (this.actor.limited && !game.user.isGM) return;
      addNumberSteppers(root);
      const actor = this.actor;
      const report = error => ui.notifications.error(error.message);
      const canEditSet = () => this.isEditable && (!actor.isToken ||
        !!game.scenes.get(actor.token?.parent?.id)?.tokens.has(actor.token?.id));
      const canBuildSet = () => canEditSet() && this.buildUnlocked;
      root.addEventListener("dragstart",event => {
        const member = event.target.closest("summary[data-set-member]");
        if (!member || !canBuildSet()) return;
        event.stopPropagation();
        event.dataTransfer.setData(POWER_SET_DRAG,JSON.stringify({actor:actor.uuid,member:member.dataset.setMember}));
        event.dataTransfer.effectAllowed = "move";
      });
      root.addEventListener("dragover",event => {
        if (canBuildSet() && event.dataTransfer.types.includes(POWER_SET_DRAG) &&
            event.target.closest("summary[data-set-target]")) event.preventDefault();
      });
      root.addEventListener("drop",event => {
        const set = event.target.closest("summary[data-set-target]");
        if (!set || !event.dataTransfer.types.includes(POWER_SET_DRAG)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!canBuildSet()) return;
        void Promise.resolve().then(() => {
          const details = JSON.parse(event.dataTransfer.getData(POWER_SET_DRAG) || "null");
          if (details?.actor === actor.uuid) return movePowerSetMember(actor,set.dataset.setTarget,details.member,canBuildSet);
        }).catch(report);
      },true);
      root.addEventListener("toggle",event => {
        const id = event.target.dataset?.powerSet;
        if (!id || !root.isConnected) return;
        if (event.target.open) this.#openedPowerSets.add(id);
        else this.#openedPowerSets.delete(id);
      },true);
      const openItem = element => actor.items.get(element.dataset.item)?.sheet?.render(true);
      const openAsset = async element => {
        const asset = await resolveEquipmentAsset(element.dataset.asset);
        if (asset) asset.sheet?.render(true);
        else ui.notifications.warn("This Equipment link is unavailable.");
      };
      const updateSkillLink = (type, index, attackIndex, unlink = false) => {
        if (!this.buildUnlocked || !COMBAT_SKILLS.has(type)) return;
        const skill = actor.system.competence[type]?.list?.[index];
        if (!skill) return;
        const basic = Object.hasOwn(BASIC_ATTACKS,attackIndex) ? BASIC_ATTACKS[attackIndex] : null;
        const existing = basic && entries(actor.system.attaque)
          .find(([,attack]) => matchesBasicAttack(attack,attackIndex,basic));
        const savedIndex = existing ? existing[0] : attackIndex;
        const attack = actor.system.attaque?.[savedIndex];
        if (unlink) {
          if (!skill._id || attack?.links?.skill !== skill._id) return;
          return actor.update(unlinkAttack(actor,savedIndex,attack,true));
        }
        if (!(skill.rang > 0) || attack?.links?.skill) return;
        if ((attack ? combatSkillType(actor,attack) : basic?.skill) !== type) return;
        const skillId = skill._id || foundry.utils.randomID();
        const path = "system.attaque."+savedIndex;
        const patch = attack ? {[path+".links.skill"]:skillId,[path+".type"]:type}
          : newBasicAttack(actor,attackIndex,basic,skillId);
        if (!skill._id) patch["system.competence."+type+".list."+index+"._id"] = skillId;
        return actor.update(patch);
      };
      root.addEventListener("keydown", event => {
        const action = event.target.closest("a.mm3cs-action");
        if (!action || !["Enter"," "].includes(event.key)) return;
        event.preventDefault();
        if (event.repeat) return;
        action.dispatchEvent(new MouseEvent("click",{
          bubbles:true,cancelable:true,altKey:event.altKey,shiftKey:event.shiftKey
        }));
      });
      root.addEventListener("click", event => {
        const link = event.target.closest("a.roll[data-type='attaque'],a.rollPwr[data-id]");
        if (!link || !actor.getFlag(ID,"powerSets")) return;
        const actionId = link.dataset.type === "attaque" ? link.dataset.id : undefined;
        const powerId = actionId ? game.mm3.getAtk(actor,actionId)?.data?.links?.pwr : link.dataset.id;
        if (setAllowsUse(actor,powerSetTree(actor),powerId,actionId)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        ui.notifications.warn("This power is unavailable. Check its grouping on the Powers tab.");
      },true);
      root.addEventListener("click", event => {
        const link = event.target.closest("a[data-mm3cs-basic]");
        if (!link || event.button !== 0) return;
        const id = link.dataset.id;
        const basic = BASIC_ATTACKS[id];
        const existing = game.mm3.getAtk(actor,id);
        const {score} = basicAttackScore(actor,basic,existing?.data);
        const strategy = actor.system.strategie?.total;
        $(link).data({total:score,strattaque:strategy?.attaque ?? 0,streffet:strategy?.effet ?? 0});
        if (existing) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!this.isEditable || this.#preparingBasicAttack) return;
        this.#preparingBasicAttack = true;
        const prepare = async () => {
          await actor.update(newBasicAttack(actor,id,basic));
          // Replay through the same native sheet and extension listeners after the attack exists.
          link.dispatchEvent(new MouseEvent("click",{
            bubbles:true,cancelable:true,altKey:event.altKey,shiftKey:event.shiftKey
          }));
        };
        void prepare().catch(report).finally(() => { this.#preparingBasicAttack = false; });
      },true);
      root.addEventListener("click", event => {
        const control = event.target.closest("button[data-command]");
        if (!control) return;
        const {command,key,value} = control.dataset;
        if (command === "item") {
          openItem(control);
          return;
        }
        const update = async () => {
          if (command === "open-equipment-asset") return openAsset(control);
          if (command === "show-portrait" && !this.buildUnlocked) return showActorPortrait(actor);
          if (command === "token-image") {
            const token = actor.token ?? actor.prototypeToken;
            const src = token?.texture?.src;
            if (!this.buildUnlocked) {
              if (src) return new foundry.applications.apps.ImagePopout({
                src,window:{title:actor.name+" Token"}
              }).render(true);
              return;
            }
            const picker = new foundry.applications.apps.FilePicker({
              type:"image",current:src,
              callback:path => {
                if (!canBuildSet() || (actor.token ?? actor.prototypeToken) !== token) return;
                const target = actor.isToken ? token : actor;
                const field = actor.isToken ? "texture.src" : "prototypeToken.texture.src";
                void target.update({[field]:path}).catch(report);
              }
            });
            return picker.render({force:true});
          }
          if (command === "import-hero-lab-current") return openHeroLabImport(this,"current");
          if (command === "import-hero-lab-new") return openHeroLabImport(this,"new");
          if (!this.isEditable) return;
          if (command === "use-power") return usePower(control,event);
          if (["edit-power-set","remove-power-set","select-power-set-option","toggle-power-set","configure-set-action"].includes(command)) {
            if (this.#editingPowerSet || !canEditSet()) return;
            this.#editingPowerSet = true;
            try {
              if (command === "select-power-set-option") return await changePowerSetOption(actor,key,value,canEditSet);
              if (command === "toggle-power-set") return await serializePowerSetChange(actor,() =>
                canEditSet() && togglePowerBundle(actor,key));
              if (!canBuildSet()) return;
              if (command === "edit-power-set") return await editPowerSet(actor,key,canBuildSet);
              if (command === "configure-set-action") {
                const node = powerSetTree(actor).nodes.get(key);
                const action = linkedSetAction(actor,node);
                const draft = linkedActionDraft(node);
                if (action || draft) return await editAction(actor,action?._id,actorAppearance(actor),
                  () => canBuildSet() && powerSetTree(actor).records.has(key),draft);
                return;
              }
              return await removePowerSet(actor,key,canBuildSet);
            } finally {
              this.#editingPowerSet = false;
            }
          }
          if (command === "lock") {
            if (this.buildUnlocked) await saveActiveEditors(this);
            this.#unlocked = !this.#unlocked;
            this.#showMisc = false;
            return this.render(false);
          }
          if (command === "show-misc" && this.buildUnlocked) {
            this.#showMisc = !this.#showMisc;
            return this.render(false);
          }
          if (command === "check") {
            const score = Number(control.dataset.total);
            if (!this.buildUnlocked && control.dataset.total !== "" && Number.isFinite(score)) {
              return rollStd(actor,control.dataset.name,score,{shift:event.shiftKey,alt:event.altKey});
            }
            return;
          }
          if (!["counter","maneuver","reset-maneuvers","movement"].includes(command) && !this.buildUnlocked) return;
          switch (command) {
            case "counter": {
              if (!["heroisme","blessure"].includes(key) || !["1","-1"].includes(value)) return;
              this.#counterChanges = this.#counterChanges.catch(() => {}).then(() => {
                if (canEditSet()) return actor.update({["system."+key]:Math.max(0,Number(actor.system[key] ?? 0)+Number(value))});
              });
              return this.#counterChanges;
            }
            case "unlink-equipment-asset":
              return this.#editEquipment(() => canBuildSet() && unlinkEquipmentAsset(actor,control.dataset.asset));
            case "maneuver": {
              const row = maneuverRows(actor,actor.items.filter(item => item.type === "talent")).find(entry => entry.key === key);
              const amount = Number(value);
              if (!row?.steps.some(step => step.value === amount)) return;
              const path = "system.strategie.";
              const patch = {[path+key+"."+row.up]:amount,[path+key+"."+row.down]:-amount};
              if (row.identified && amount > 2) {
                for (const [direction,requested,defaultBase] of [[row.up,amount,2],[row.down,-amount,-2]]) {
                  const field = LIMIT_FIELDS[direction];
                  const base = row.base[field]?.base ?? defaultBase;
                  const missing = requested-(row.effective[direction] ?? base);
                  if (Math.sign(missing) === Math.sign(requested)) {
                    patch[path+"limite."+key+"."+field+".base"] = base+missing;
                  }
                }
              }
              return actor.update(patch);
            }
            case "reset-maneuvers": {
              const patch = Object.fromEntries(MANEUVERS.flatMap(([maneuver,,up,down]) =>
                [up,down].map(stat => ["system.strategie."+maneuver+"."+stat,0])));
              return actor.update(patch);
            }
            case "palette":
              if (Object.hasOwn(PALETTES,key)) return actor.setFlag(ID,"palette",key);
              return;
            case "theme":
              if (Object.hasOwn(THEMES,key)) return actor.setFlag(ID,"theme",key);
              return;
            case "generate-actions":
              return generateActions(actor,() => this.buildUnlocked);
            case "animate-basic": {
              const edit = animationEditor();
              if (!edit || !Object.hasOwn(BASIC_ATTACKS,key) || this.#preparingBasicAttack) return;
              // The animation belongs to a stable Action ID. Create the same record as
              // the first roll, without dispatching a roll from this editor.
              this.#preparingBasicAttack = true;
              try {
                if (!game.mm3.getAtk(actor,key)) await actor.update(newBasicAttack(actor,key,BASIC_ATTACKS[key]));
                if (this.buildUnlocked && game.mm3.getAtk(actor,key)) await edit(actor,key);
              } finally {
                this.#preparingBasicAttack = false;
              }
              return;
            }
            case "configure-action":
              return editAction(actor,key,actorAppearance(actor),() => this.buildUnlocked);
            case "create-item": {
              if (!Object.hasOwn(ITEM_TYPES,key)) return;
              const name = game.i18n.localize("ITEM.Type"+key[0].toUpperCase()+key.slice(1));
              const sheetClass = Object.keys(CONFIG.Item.sheetClasses?.[key] ?? {}).find(id => id.startsWith(ID+"."));
              const [item] = await actor.createEmbeddedDocuments("Item",[{
                name, type:key, img:"systems/"+SYSTEM+"/assets/icons/"+key+".svg",
                ...(sheetClass ? {flags:{core:{sheetClass}}} : {})
              }]);
              const sheet = item?.sheet;
              return typeof sheet?.openUnlocked === "function" ? sheet.openUnlocked() : sheet?.render(true);
            }
            case "delete-item": {
              const item = actor.items.get(key);
              if (!item || !Object.hasOwn(ITEM_TYPES,item.type)) return;
              const name = foundry.utils.escapeHTML(item.name);
              const confirmed = await foundry.applications.api.DialogV2.confirm({
                window:{title:"Delete "+ITEM_TYPES[item.type]},
                content:"<p>Are you sure you want to delete <strong>"+name+"</strong>?</p>",
                yes:{label:"Delete",default:false}, no:{label:"Cancel",default:true}, rejectClose:false
              });
              if (confirmed === true && this.buildUnlocked && actor.items.get(key) === item) {
                return item.delete();
              }
              return;
            }
            case "add-specialty": {
              if (!SPECIALTY_TYPES.includes(key)) return;
              const skill = actor.system.competence[key];
              if (!skill?.list || !skill.modele) return;
              const index = Math.max(0,...Object.keys(skill.list).map(Number).filter(Number.isFinite))+1;
              const model = actor.toObject().system.competence[key].modele;
              return actor.update({["system.competence."+key+".list."+index]:{
                ...model,_id:foundry.utils.randomID()
              }});
            }
            case "unlink-skill":
              return updateSkillLink(control.dataset.skillType,control.dataset.skillIndex,key,true);
            case "add-complication": {
              const keys = Object.keys(actor.system.complications ?? {}).map(Number).filter(Number.isFinite);
              return actor.update({["system.complications."+(Math.max(0,...keys)+1)]:{label:"",description:""}});
            }
            case "remove-complication":
              return actor.update({["system.complications.-="+key]:null});
            case "movement": {
              const patch = Object.fromEntries(entries(actor.system.vitesse?.list)
                .map(([id]) => ["system.vitesse.list."+id+".selected",id===key]));
              return actor.update(patch);
            }
          }
        };
        const disableWhilePending = ["lock","use-power","generate-actions","configure-action","create-item","delete-item",
          "add-specialty","add-complication","reset-maneuvers","import-hero-lab-current","import-hero-lab-new"].includes(command);
        if (disableWhilePending) control.disabled = true;
        void update().catch(report).finally(() => {
          if (disableWhilePending && control.isConnected) control.disabled = false;
        });
      });
      expandOrOpen(root,"summary[data-item]",openItem);
      expandOrOpen(root,"summary[data-asset]",element => void openAsset(element).catch(report));
      if (!this.buildUnlocked) return;
      html.find("select[data-link-skill]").on("change", event => {
        event.stopPropagation();
        const {value,dataset} = event.currentTarget;
        if (value) void Promise.resolve().then(() => updateSkillLink(dataset.skillType,dataset.skillIndex,value)).catch(report);
      });
      html.find("[data-identity-field]").on("change", event => {
        event.stopPropagation();
        if (!this.buildUnlocked) return;
        const {value,dataset,defaultValue} = event.currentTarget;
        const field = dataset.identityField;
        const text = value.trim();
        if (field === "name" && !text) {
          event.currentTarget.value = defaultValue;
          return ui.notifications.warn("Enter a character name.");
        }
        const fields = {name:"name",identity:"system.identite.name",visibility:"system.identite.secret"};
        if (Object.hasOwn(fields,field)) {
          void actor.update({[fields[field]]:field === "visibility" ? value === "secret" : text}).catch(report);
        }
      });
      html.find("input[data-identity-field]").on("keydown", event => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        event.currentTarget.blur();
      });
      html.find("select[data-character-type]").on("change", event => {
        event.stopPropagation();
        const type = event.currentTarget.value;
        if (!this.buildUnlocked || !game.user.isGM || !CHARACTER_TYPES.includes(type)) return;
        const minion = type === "Minion";
        const scope = game.modules.get(AUTOMATIONS) || actor.flags?.[AUTOMATIONS]?.minion !== undefined ? AUTOMATIONS : ID;
        const patch = {["flags."+scope+".minion"]:minion};
        if (!minion) patch["flags."+ID+".characterType"] = type;
        void actor.update(patch).catch(report);
      });
      html.find("input[data-ability], input[data-rank-path], input[data-specialty-name], input[data-score-misc], [data-misc-note]").on("change", event => {
        event.stopPropagation();
        if (!this.buildUnlocked) return;
        const input = event.currentTarget;
        if (input.dataset.specialtyName) {
          void actor.update({[input.dataset.specialtyName]:input.value.trim()}).catch(report);
          return;
        }
        if (input.dataset.miscNote) {
          void actor.update({["flags."+ID+".scoreMiscNotes."+input.dataset.miscNote]:input.value.trim()}).catch(report);
          return;
        }
        if (input.dataset.scoreMisc) {
          const misc = Number(input.value);
          if (!Number.isInteger(misc) || !input.checkValidity()) {
            input.value = input.defaultValue;
            return ui.notifications.warn("Enter a whole number for Misc.");
          }
          void actor.update({[input.dataset.scoreMisc]:misc}).catch(report);
          return;
        }
        if (!input.value.trim() || input.value.trim() === "—") {
          input.value = input.defaultValue;
          return;
        }
        const value = Number(input.value);
        if (!Number.isInteger(value) || !input.checkValidity()) {
          input.value = input.defaultValue;
          return ui.notifications.warn(input.dataset.ability ? "Enter a whole number for the ability rank." : "Enter a nonnegative whole number for the rank.");
        }
        if (input.dataset.rankPath) {
          const rankPath = input.dataset.rankPath;
          const patch = {[rankPath]:value};
          const specialty = /^system\.competence\.(combatcontact|combatdistance)\.list\.([^.]+)\.rang$/.exec(rankPath);
          if (value === 0 && specialty) {
            const [,type,index] = specialty;
            const skillId = actor.system.competence[type]?.list?.[index]?._id;
            for (const [attackIndex,attack] of entries(actor.system.attaque)) {
              if (skillId && attack.type === type && attack.links?.skill === skillId) {
                Object.assign(patch,unlinkAttack(actor,attackIndex,attack,false));
              }
            }
          }
          void actor.update(patch).catch(report);
          return;
        }
        const path = "system.caracteristique."+input.dataset.ability;
        void actor.update({[path+".base"]:value,[path+".absente"]:value===-5}).catch(report);
      });
    }
  }

  foundry.applications.apps.DocumentSheetConfig.registerSheet(foundry.documents.Actor,ID,MM3CharacterSheet,{
    types:["personnage"],makeDefault:false,label:"MM3e Character Sheet"
  });
});

Hooks.once("setup", () => {
  if (game.system.id === SYSTEM && game.system.version === "1.40.8") {
    const models = CONFIG.Actor.dataModels;
    installGroupingPowerPoints(models.personnage);
    for (const type of ["vehicule","qg"]) installGroupingPowerPoints(models[type],true);
  }
});

Hooks.once("ready", () => {
  if (game.system.id !== SYSTEM || game.system.version !== "1.40.8") return;
  for (const actor of game.actors) {
    if (actor.getFlag(ID,"powerSets")) actor.reset();
  }
});




