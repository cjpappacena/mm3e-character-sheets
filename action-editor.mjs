import {characterAttackBonus} from "./attack-bonus.mjs";
import {actionConfiguration,animationEditor,configureResistance,resistanceOptions} from "./resistance.mjs";
import {addNumberSteppers} from "./number-steppers.mjs";

const MODULE_ID = "mm3e-character-sheets";
const TYPES = {dmg:"Damage",affliction:"Affliction",other:"Other",linked:"Linked (Damage + Affliction)"};
const DEFENSES = {esquive:"Dodge",parade:"Parry",vigueur:"Fortitude",robustesse:"Toughness",volonte:"Will"};
const ABILITIES = {force:"Strength",endurance:"Stamina",agilite:"Agility",dexterite:"Dexterity",
  combativite:"Fighting",intelligence:"Intellect",sensibilite:"Awareness",presence:"Presence"};
const EFFECTS = [["dmg","Damage"],["affliction","Affliction"]];
const AFFLICTION_DEGREES = [
  ["dazed","enthralled","tired","slow","decreased","vulnerability"],
  ["eye","defenseless","disabled","exhausted","stuck","prone","stun"],
  ["sleep","controlled","neutralized","paralysis","transformed","insensitive"]
];
const options = (labels,value) => Object.entries(labels).map(([key,label]) => ({key,label,selected:key === value}));


function trainedCombatSkills(actor) {
  return [["combatcontact","Close Combat"],["combatdistance","Ranged Combat"]].flatMap(([type,label]) =>
    Object.values(actor.system.competence?.[type]?.list ?? {})
      .filter(skill => skill.rang > 0 && skill._id)
      .map(skill => ({type,id:skill._id,label:label+(skill.label ? " ("+skill.label+")" : "")})));
}

function controls(actor,attack,appearance,extension) {
  const statuses = Object.fromEntries(CONFIG.statusEffects.map(({id,label,name}) =>
    [id,game.i18n.localize(name ?? label ?? id)]).sort((a,b) => a[1].localeCompare(b[1])));
  const type = extension?.typeFor(attack) ?? (attack.isDmg ? (attack.isAffliction ? "linked" : "dmg") :
    attack.isAffliction ? "affliction" : "other");
  return {
    ...appearance, attack, type, character:actor.type === "personnage",
    ranges:options({auto:"Automatic",contact:"Close",distance:"Ranged"},attack.mm3csRange || "auto"), types:options({...TYPES,...extension?.types},type),
    passive:options(DEFENSES,attack.save.passive.type),
    abilities:actor.type === "personnage" ? options(ABILITIES,attack.links.ability) : [],
    powers:actor.items.filter(item => item.type === "pouvoir").map(item =>
      ({key:item.id,label:item.name,selected:item.id === attack.links.pwr})),
    skills:trainedCombatSkills(actor).map(skill => ({...skill,selected:skill.id === attack.links.skill})),
    effects:EFFECTS.map(([key,label]) => ({
      key,label,save:attack.save[key],resistances:resistanceOptions(attack.save[key]),
      degrees:key === "affliction" ? AFFLICTION_DEGREES.map((ids,index) => {
        const existing = attack.repeat.affliction[index]?.status ?? [];
        return {degree:index+1,statuses:[...new Set([...ids,...existing])].filter(id => Object.hasOwn(statuses,id))
          .map(id => ({id,label:statuses[id],selected:existing.includes(id)}))};
      }) : []
    }))
  };
}

function syncControls(form,extension) {
  const fields = form.elements;
  const type = fields.effectType.value;
  const area = fields.area.checked;
  if (area) fields.attackRoll.checked = false;
  const rolled = fields.attackRoll.checked;
  if (!rolled) fields.criticals.checked = false;
  const linkedRank = type !== "linked" && (fields.ability?.value || fields.power.value);
  const visibility = {
    rolled, critical:rolled && fields.criticals.checked,
    bonus:rolled && !fields.attackRange && !fields.skill.value, skillBonus:rolled && (!!fields.attackRange || !!fields.skill.value),
    area, other:type === "other",
    dmg:type === "dmg" || type === "linked" || type === "linkedDamageOther",
    affliction:type === "affliction" || type === "linked" || type === "linkedAfflictionOther",
    secondary:!!extension?.hasSecondary(type),
    manualRank:!linkedRank, linkedRank:!!linkedRank
  };
  for (const field of form.querySelectorAll("[data-action-visible]")) {
    field.hidden = !visibility[field.dataset.actionVisible];
  }
  // A field can be hidden by its own section or by an ancestor.
  for (const control of form.querySelectorAll("input,select,textarea")) control.disabled = !!control.closest("[hidden]");
  fields.attackRoll.disabled = area;
  for (const summary of form.querySelectorAll("[data-affliction-summary]")) {
    const selected = fields.namedItem("affliction outcomes "+summary.dataset.afflictionSummary)?.selectedOptions ?? [];
    summary.textContent = [...selected].map(option => option.text.trim()).join(", ") || "None";
  }
}

export async function editAction(actor,id,appearance,canEdit,defaults) {
  const {deepClone,mergeObject,randomID} = foundry.utils;
  const {DialogV2} = foundry.applications.api;
  const source = () => actor.toObject().system.attaque ?? {};
  const current = id ? Object.entries(source()).find(([,attack]) => attack._id === id) : null;
  if (id && !current) throw new Error("This Action no longer exists.");
  const attack = mergeObject(deepClone(CONFIG.MM3.StdAtk),current?.[1] ?? defaults ?? {});
  if (!(attack.critique >= 1 && attack.critique <= 20)) attack.critique = 20;
  const extension = actionConfiguration();
  const priorNotes = id ? actor.getFlag(MODULE_ID,"actionNotes")?.[id] : null;
  const content = document.createElement("div");
  content.innerHTML = await foundry.applications.handlebars.renderTemplate(
    "modules/"+MODULE_ID+"/templates/action-editor.hbs",{...controls(actor,attack,appearance,extension),
      extensionFields:extension ? await extension.fields(attack,priorNotes) : ""});
  // Animations are saved separately on an existing Action. New Actions need an ID first.
  if (id && actor.type === "personnage" && animationEditor()) {
    const configure = document.createElement("button");
    configure.type = "button";
    configure.textContent = "Configure Animation";
    configure.dataset.mm3csAnimation = "";
    content.append(configure);
  }
  const openAnimation = () => {
    if (canEdit()) animationEditor()?.(actor,id);
  };
  const result = await DialogV2.wait({
    classes:["mm3cs","mm3cs-action-editor"],window:{title:id ? "Edit Action" : "Add Action",resizable:true},
    position:{width:640,height:650},content,rejectClose:false,
    render:(_event,dialog) => {
      const form = dialog.element?.querySelector("form");
      if (!form) return;
      // DialogV2 can rebuild the supplied markup. Bind to the live button on each render.
      form.querySelector("[data-mm3cs-animation]")?.addEventListener("click",openAnimation);
      addNumberSteppers(form);
      syncControls(form,extension);
      form.addEventListener("change",() => syncControls(form,extension));
    },
    buttons:[
      {action:"save",label:"Save Action",default:true,callback:(_event,button) => new FormData(button.form)},
      {action:"cancel",label:"Cancel"}
    ]
  });
  if (!(result instanceof FormData) || !canEdit()) return;

  const read = name => String(result.get(name) ?? "").trim();
  const integer = (name,min = -Infinity,max = Infinity) => {
    const value = Number(read(name));
    if (!read(name) || !Number.isInteger(value) || value < min || value > max) throw new Error("Enter a valid value for "+name+".");
    return value;
  };
  const label = read("name");
  const effectType = read("effectType");
  if (!label || !Object.hasOwn({...TYPES,...extension?.types},effectType)) throw new Error("Enter an Action name and effect.");
  const effects = source();
  const key = current?.[0] ?? Math.max(0,...Object.keys(effects).map(Number).filter(Number.isFinite))+1;
  if (id && effects[key]?._id !== id) throw new Error("This Action changed while you were editing. Open it again.");
  const next = mergeObject(deepClone(CONFIG.MM3.StdAtk),effects[key] ?? {});
  const ability = read("ability");
  const power = read("power");
  const area = result.has("area");
  const rolled = !area && result.has("attackRoll");
  const skillId = read("skill");
  const skill = trainedCombatSkills(actor).find(entry => entry.id === skillId);
  if ((skillId && !skill) || (ability && !Object.hasOwn(ABILITIES,ability)) ||
    (power && actor.items.get(power)?.type !== "pouvoir")) throw new Error("An Action link is unavailable. Open the editor again.");
  Object.assign(next,{_id:id ?? randomID(),label,text:read("description"),
    isDmg:effectType === "dmg" || effectType === "linked" || effectType === "linkedDamageOther",
    isAffliction:effectType === "affliction" || effectType === "linked" || effectType === "linkedAfflictionOther"});
  Object.assign(next.links,{ability,pwr:power});
  next.settings.noatk = !rolled;
  next.settings.nocrit = !rolled || !result.has("criticals");
  if (rolled) {
    next.links.skill = skill?.id ?? "";
    next.type = skill?.type ?? "other";
    next.save.passive.type = read("targetDefense");
    if (!next.settings.nocrit) next.critique = integer("critical threshold",1,20);
    if (actor.type === "personnage") next.mm3csRange = read("attackRange");
    if (actor.type === "personnage" || skill) next.mod.atk = integer("attack modifier");
    else next.attaque = integer("attack bonus");
    if (actor.type === "personnage") next.attaque = characterAttackBonus(actor,next);
  }
  next.area.has = area;
  if (area) next.area.esquive = integer("Dodge DC adjustment");
  const linkedRank = effectType !== "linked" && (ability || power);
  if (linkedRank) {
    next.mod.eff = integer("effect modifier");
    next.effet = 0;
  }
  if (effectType === "other") {
    if (!linkedRank) next.effet = integer("other rank",0);
  }
  for (const [kind,flag] of [["dmg","isDmg"],["affliction","isAffliction"]]) {
    if (!next[flag]) continue;
    configureResistance(next.save[kind],read(kind+" resistance"));
    next.save[kind].defense = integer(kind+" base DC",0);
    if (!linkedRank) {
      next.save[kind].effet = integer(kind+" rank",0);
      if (effectType !== "linked") next.effet = next.save[kind].effet;
    } else if (!power) {
      // Some native roll paths read the fixed rank for an ability-only Action.
      next.save[kind].effet = Math.max(0,Number(actor.system.caracteristique[ability]?.total ?? 0)+next.mod.eff);
    }
    if (kind === "affliction") {
      next.repeat.affliction = AFFLICTION_DEGREES.map((ids,index) => {
        const row = next.repeat.affliction[index] ?? {value:0};
        const selected = result.getAll("affliction outcomes "+(index+1));
        return {...row,status:[...new Set([...ids,...(row.status ?? [])])].filter(id => selected.includes(id))};
      });
    }
  }
  const patch = {["system.attaque."+key]:next};
  extension?.save(next,effectType,read,integer,priorNotes,patch);
  return actor.update(patch);
}
