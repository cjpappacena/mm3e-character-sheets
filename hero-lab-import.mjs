import {ID} from "./appearance.mjs";
import {ABILITIES,DEFENSES,attr,child,content,cost,html,icon,integer,name,normalize,powerPreview,readPower,rows} from "./hero-lab-powers.mjs";
import {applyPowerSetState,powerSetTree,validatePowerSets} from "./power-sets.mjs";
import {linkEquipmentAsset} from "./equipment-assets.mjs";
import {powerProfile} from "./action-generation.mjs";
import {readHeroLabFile} from "./hero-lab-portfolio.mjs";
import {currentActorError,openCurrentActorImport} from "./hero-lab-current-actor.mjs";

const SKILLS = {acrobatics:"acrobaties",athletics:"athletisme",deception:"duperie",expertise:"expertise",
  insight:"perspicacite",intimidation:"intimidation",investigation:"investigation",perception:"perception",
  persuasion:"persuasion","sleight of hand":"habilete",stealth:"discretion",technology:"technologie",
  treatment:"soins",vehicles:"vehicules","close combat":"combatcontact","ranged combat":"combatdistance"};
const DEFENSE_ABILITIES = {dodge:"agility",parry:"fighting",fortitude:"stamina",toughness:"stamina",will:"awareness"};
const SPECIALTIES = new Set(["expertise","combatcontact","combatdistance"]);
const CONDITION_IDS = {dazed:"dazed",entranced:"enthralled",fatigued:"tired",hindered:"slow",impaired:"decreased",
  vulnerable:"vulnerability",compelled:"eye",defenseless:"defenseless",disabled:"disabled",exhausted:"exhausted",
  immobile:"stuck",prone:"prone",stunned:"stun",asleep:"sleep",controlled:"controlled",incapacitated:"neutralized",
  paralyzed:"paralysis",transformed:"transformed",unaware:"insensitive"};
const SIZE_NAMES = ["Miniscule","Tiny Object","Diminutive","Tiny","Small","Medium","Large","Huge","Gargantuan","Colossal","Awesome"];
const SIZE_KEYS = ["Insignifiante","infime","minuscule","minime","petite","intermediaire","grand","enorme","gigantesque","colossal","titanesque"];
const STOCK_ATTACKS = new Set(["unarmed","throw","grab"]);
const importInProgress = new WeakSet();
const sectionMap = (node,section,row) => new Map(rows(node,section,row).map(entry => [normalize(name(entry)),entry]));
const absentAbility = entry => attr(entry,"text") === "-" && cost(entry) === -10;

export function parseHeroLabXml(xml, Parser = DOMParser) {
  if (typeof xml !== "string" || !xml.trim()) throw new Error("Select a Hero Lab XML export.");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Hero Lab XML with a document type or entity declaration is unsupported.");
  const parsed = new Parser().parseFromString(xml,"application/xml");
  if (parsed.getElementsByTagName("parsererror").length) throw new Error("The file contains invalid XML.");
  const characters = rows(parsed.documentElement,"public","character");
  if (parsed.documentElement?.localName !== "document" || !characters.length) {
    throw new Error("No characters were found in this Hero Lab XML export.");
  }
  return characters;
}

function readCharacterStats(node, system, context, abilities) {
  const defenses = sectionMap(node,"defenses","defense");
  const shownAbilities = new Map();
  const characterStats = {}, defenseStats = {}, skills = {};
  let abilityPoints = 0;
  let defensePoints = 0;
  let skillRanks = 0;
  const activeBonuses = {};
  const activeGrowth = {};
  const inactiveInArrays = new Set();
  function allLeaves(id) {
    const grouping = context.sets[id];
    return grouping ? grouping.members.flatMap(allLeaves) : [id];
  }
  for (const set of Object.values(context.sets)) {
    if (set.mode === "array" || set.mode === "dynamic") {
      for (const option of set.members) {
        if (set.mode === "array" ? option !== set.selected : !set.ranks[option]) {
          for (const leaf of allLeaves(option)) inactiveInArrays.add(leaf);
        }
      }
    }
  }
  for (const effect of context.effects) {
    if (!effect.item.system.activate || inactiveInArrays.has(effect.id)) continue;
    for (const [key,value] of Object.entries(effect.bonuses)) {
      activeBonuses[key] = (activeBonuses[key] ?? 0)+value;
      if (effect.item.flags[ID].baseEffect === "Growth") activeGrowth[key] = (activeGrowth[key] ?? 0)+value;
    }
  }
  for (const [label,entry] of abilities) {
    if (!Object.hasOwn(ABILITIES,label)) {
      context.warn("Review ability "+name(entry)+".");
      continue;
    }
    const exportedBase = integer(attr(entry,"base"));
    const absent = absentAbility(entry);
    const beforeGrowth = exportedBase-(activeGrowth[label] ?? 0);
    // Some exports include active Growth in the base score. Per-ability PP records what was purchased.
    const purchased = Math.max(-5,!absent && cost(entry) === beforeGrowth*2 ? beforeGrowth : exportedBase);
    characterStats[ABILITIES[label]] = {base:purchased,absente:absent};
    abilityPoints += absent ? -10 : purchased*2;
    const shown = absent ? 0 : integer(attr(entry,"modified"),exportedBase);
    shownAbilities.set(label,shown);
    if (!absent && shown !== purchased+(activeBonuses[label] ?? 0)) {
      context.warn(name(entry)+" differs from the exported total. Review the trait’s bonuses.");
    }
  }
  for (const [label,entry] of defenses) {
    if (!Object.hasOwn(DEFENSES,label)) {
      context.warn("Review defense "+name(entry)+".");
      continue;
    }
    const purchased = cost(entry) ?? 0;
    defenseStats[DEFENSES[label]] = {base:purchased};
    defensePoints += purchased;
    const prepared = purchased+(shownAbilities.get(DEFENSE_ABILITIES[label]) ?? 0)+(activeBonuses[label] ?? 0);
    if (integer(attr(entry,"modified"),prepared) !== prepared) {
      context.warn(name(entry)+" differs from the exported total. Review conditional defense bonuses.");
    }
  }
  for (const entry of rows(node,"skills","skill")) {
    const [family,...descriptor] = name(entry).split(":");
    const key = SKILLS[normalize(family)];
    const ranks = integer(attr(entry,"base"));
    if (!key) {
      if (ranks) context.warn("Review unmapped skill "+name(entry)+".");
      continue;
    }
    context.skillNames[key] = family.trim();
    skillRanks += ranks;
    if (SPECIALTIES.has(key)) {
      if (!ranks) continue;
      skills[key] ??= {list:{}};
      const specialty = {_id:context.id(),label:descriptor.join(":").trim(),rang:ranks,autre:0};
      if (key === "expertise") {
        specialty.carCanChange = true;
        specialty.car = "int";
      }
      skills[key].list[Object.keys(skills[key].list).length] = specialty;
    } else skills[key] = {rang:ranks};
  }
  Object.assign(system,{caracteristique:characterStats,defense:defenseStats,competence:skills});
  return {abilities:abilityPoints,defenses:defensePoints,skills:Math.ceil(skillRanks/2)};
}

function prepareAction(node, power, context) {
  const label = name(node);
  const summary = attr(power?.node,"summary");
  const base = power?.item.flags[ID].baseEffect;
  const stock = normalize(label);
  const type = base === "Affliction" || (!base && /\baffliction \d+$/i.test(label)) ? "affliction" :
    base === "Damage" || /\bdamage \d+$/i.test(label) || ["unarmed","throw"].includes(stock) ? "dmg" : "other";
  const ranged = power?.item.system.portee === "distance" || stock === "throw" || /^ranged\b/i.test(attr(node,"special"));
  const noRoll = /\barea\b/i.test(label) || power?.item.system.portee === "perception";
  const area = /\barea\b/i.test(label) || rows(power?.node,"extras","extra").some(extra => /\barea\b/i.test(name(extra)));
  const attack = structuredClone(context.attackTemplate);
  const actionName = power && label.includes(":") ? label.split(":")[0].trim() : label;
  Object.assign(attack,{_id:context.id(),label:actionName,attaque:integer(attr(node,"attack")),critique:integer(attr(node,"crit").split("-")[0],20),
    isDmg:type === "dmg",isAffliction:type === "affliction",text:""});
  attack.settings.noatk = noRoll || area;
  attack.settings.nocrit = noRoll || area;
  attack.area.has = area;
  attack.save.passive.type = ranged ? "esquive" : "parade";
  const save = attack.save[type];
  const hintedResistance = rows(power?.node,"elements","element").find(element => /^resisted by:/i.test(name(element)));
  const alternate = rows(power?.node,"extras","extra").find(extra => /^alternate resistance/i.test(name(extra)));
  const resistance = attr(hintedResistance,"info") || attr(alternate,"info") ||
    name(alternate).match(/\(([^)]+)\)/)?.[1] || summary.match(/Resisted by:\s*([A-Za-z]+)\b/i)?.[1] || "";
  if (Object.hasOwn(DEFENSES,normalize(resistance))) save.type = DEFENSES[normalize(resistance)];
  else if (resistance || type === "affliction") context.warn(label+" — Review the resistance.");
  const dc = integer(attr(node,"dc"),null);
  const rank = power?.item.system.cout.rang ?? Math.max(0,(dc ?? save.defense)-save.defense);
  if (type === "other" && dc !== null) {
    save.defense = Math.max(0,dc-rank);
    context.warn(label+" — Review this Action’s resolution and resistance.");
  }
  if (area) {
    const areaMod = rows(power?.node,"extras","extra").find(extra => /\barea\b/i.test(name(extra)));
    const dodgeDC = integer(attr(areaMod,"info").match(/\bDC\s+(\d+)/)?.[1] ?? "",10+rank);
    attack.area.esquive = dodgeDC-10-rank;
  }
  attack.effet = power && !power.equipmentId ? 0 : rank;
  if (power?.equipmentId) {
    const fixedRank = type === "dmg" && dc !== null ? Math.max(0,dc-save.defense) : rank;
    attack.effet = fixedRank;
    if (type !== "other") save.effet = fixedRank;
  } else if (power) {
    attack.links.pwr = power.id;
    if (dc !== null && type === "dmg") attack.mod.eff = dc-save.defense-rank;
  }
  if (type !== "other" && !power?.equipmentId) save.effet = rank;
  if (type === "affliction") {
    const degrees = rows(power?.node,"elements","element");
    for (const [index,ordinal] of ["1st","2nd","3rd"].entries()) {
      const element = degrees.find(entry => name(entry).startsWith(ordinal+" degree:"));
      const value = attr(element,"info") || summary.match(new RegExp(ordinal+" degree:\\s*(.*?)(?=,\\s*(?:[123](?:st|nd|rd) degree:|Resisted by:)|;|$)","i"))?.[1];
      if (!value || /^none$/i.test(value.trim())) {
        if (rows(power?.node,"flaws","flaw").some(flaw => /\blimited degree\b/i.test(name(flaw)))) continue;
        context.warn(label+" — Review the "+ordinal+" degree Affliction conditions.");
        continue;
      }
      const status = new Set();
      for (const condition of value.split(",")) {
        const id = CONDITION_IDS[normalize(condition)];
        if (id) status.add(id);
        else context.warn(label+" — Review Affliction condition "+condition.trim()+".");
      }
      attack.repeat.affliction[index].status = [...status];
    }
  }
  return attack;
}

function readActions(node, context) {
  const attacks = [];
  const source = rows(node,"attacks","attack");
  const linkedMembers = new Set(context.linked.flatMap(group => group.options.map(option => option.id)));
  for (const row of source) {
    const sameName = [...context.effects,...context.equipmentPowers].filter(effect => normalize(effect.name) === normalize(name(row)));
    if (sameName.length > 1) context.warn(name(row)+" — Multiple powers match this Action.");
    const [effect] = sameName.length === 1 ? sameName : [];
    if (!linkedMembers.has(effect?.id)) {
      const attack = prepareAction(row,effect,context);
      attacks.push(attack);
      if (effect?.profile) {
        const {uuid,range,area} = effect.profile;
        context.equipmentActions[attack._id] = {equipmentId:effect.equipmentId,uuid,range,area};
      }
    }
  }
  for (const {id,options} of context.linked) {
    const damage = options.find(option => option.item?.flags[ID].baseEffect === "Damage");
    const affliction = options.find(option => option.item?.flags[ID].baseEffect === "Affliction");
    const record = context.sets[id];
    if (options.length !== 2 || !damage || !affliction || damage.item.system.portee !== affliction.item.system.portee) {
      context.warn(record.name+" — Resolve this Linked Power manually.");
      continue;
    }
    const damageRow = source.find(row => name(row) === damage.name);
    const afflictionRow = source.find(row => name(row) === affliction.name);
    if (!damageRow || !afflictionRow) {
      context.warn(record.name+" — Configure the Linked Damage + Affliction Action from the grouping.");
      continue;
    }
    const combined = prepareAction(damageRow,damage,context);
    const secondary = prepareAction(afflictionRow,affliction,context);
    if (combined.area.has !== secondary.area.has || combined.attaque !== secondary.attaque) {
      context.warn(record.name+" — Review the different attack settings on these Linked effects.");
      continue;
    }
    Object.assign(combined,{label:record.name,isAffliction:true});
    combined.save.affliction = secondary.save.affliction;
    combined.repeat.affliction = secondary.repeat.affliction;
    record.actionId = combined._id;
    attacks.push(combined);
  }
  return Object.fromEntries(attacks.map((attack,i) => [i,attack]));
}

function equipmentPowerNodes(node) {
  return [...rows(node,"componentpowers","power"),...rows(node,"powers","power")]
    .flatMap(function leaves(power) {
      const nested = rows(power,"otherpowers","power");
      const alternate = rows(power,"alternatepowers","power");
      return [...(nested.length ? nested.flatMap(leaves) : [power]),...alternate.flatMap(leaves)];
    });
}

function readEquipment(node,context) {
  const assets = rows(node,"minions","character").filter(entry => ["vehicle","headquarters"].includes(normalize(attr(entry,"nature"))));
  for (const entry of rows(node,"gear","item")) {
    const label = name(entry);
    const ep = Math.max(0,cost(entry) ?? 0);
    if (STOCK_ATTACKS.has(normalize(label)) || /^dropped to ground \(empty\)$/i.test(label)) continue;
    const powerNodes = equipmentPowerNodes(entry);
    if (!ep && !powerNodes.length && !content(entry,"description")) continue;
    const details = powerNodes.map(power => name(power)+"\n"+attr(power,"summary"));
    const item = {_id:context.id(),type:"equipement",name:label,img:icon("equipement"),
      system:{cout:ep,description:html([content(entry,"description"),...details].filter(Boolean).join("\n\n"))}};
    const assetIndex = assets.findIndex(asset => normalize(name(asset)) === normalize(label));
    if (assetIndex !== -1 && !powerNodes.length) {
      item.flags = {[ID]:{heroLabAssetCharge:true}};
      assets.splice(assetIndex,1);
    }
    const temporary = {...context,items:[],effects:[],warn:()=>{},grantedAdvantages:new Set()};
    const profiles = [];
    for (const power of powerNodes) {
      const mapped = powerPreview(power,temporary,null);
      const profile = powerProfile({...mapped.item,uuid:"hero-lab-"+mapped.id,getFlag:(scope,key) => mapped.item.flags[scope]?.[key]});
      if (profile) {
        profiles.push(profile);
        context.equipmentPowers.push({...mapped,equipmentId:item._id,profile});
      } else context.warn(label+" — Review equipment effect "+mapped.name+".");
    }
    if (profiles.length) item.flags = {[ID]:{powerProfiles:profiles}};
    context.items.push(item);
    const quantity = integer(attr(entry,"quantity"),1);
    if (quantity > 1) context.warn(label+" — Review whether the "+ep+" EP cost covers all "+quantity+" copies.");
  }
}

function readAssets(node, type, system, context) {
  const rawSize = attr(child(node,"size"),"name");
  const size = SIZE_NAMES.indexOf(rawSize);
  const isVehicle = type === "vehicule";
  const sizeIndex = size >= (isVehicle ? 5 : 0) ? size : 5;
  if (sizeIndex !== size) context.warn("Review size "+rawSize+".");
  const attributes = sectionMap(node,"attributes","attribute");
  const defenses = sectionMap(node,"defenses","defense");
  const gear = rows(node,"gear","item").filter(entry => !STOCK_ATTACKS.has(normalize(name(entry))) && cost(entry) > 0);
  const resources = sectionMap(node,"resources","resource");
  const features = ["features","equipment","weapons & armor"].reduce((sum,key) => sum+integer(attr(resources.get(key),"spent")),0);
  const toughness = integer(attr(defenses.get("toughness"),"modified"));
  Object.assign(system,{taille:SIZE_KEYS[sizeIndex],cout:{particularite:features},
    particularite:html(gear.map(item => name(item)+"\n"+content(item,"description")).join("\n\n"))});
  if (isVehicle) {
    const force = cost(attributes.get("strength")) ?? 0;
    const defense = cost(defenses.get("defense")) ?? 0;
    const purchasedToughness = cost(defenses.get("toughness")) ?? 0;
    system.caracteristique = {force:{rang:force},defense:{rang:defense},robustesse:{rang:purchasedToughness}};
    return sizeIndex-5+features+force+defense+purchasedToughness;
  }
  system.robustesse = toughness;
  return sizeIndex-4+features+Math.floor(Math.max(toughness-6,0)/2);
}

export function planHeroLabCharacter(node,{id,attackTemplate}) {
  const actorName = name(node);
  if (!actorName) throw new Error("A character in this export has no name.");
  const nature = normalize(attr(node,"nature"));
  const type = nature === "vehicle" ? "vehicule" : nature === "headquarters" ? "qg" : "personnage";
  const abilities = sectionMap(node,"attributes","attribute");
  const warnings = new Set();
  const context = {id,attackTemplate,warn:message => warnings.add(message),sets:{},effects:[],items:[],linked:[],
    equipmentPowers:[],equipmentActions:{},skillNames:{},lacksStamina:type === "personnage" && absentAbility(abilities.get("stamina")),
    grantedAdvantages:new Set(),advantageCosts:new Map(rows(node,"advantages","advantage").map(a => [normalize(name(a)),cost(a)]))};
  const resources = child(node,"resources");
  const personal = child(node,"personal");
  const languages = rows(node,"languages","language").map(name);
  const biography = content(personal,"description") || content(child(node,"npc"),"description");
  const system = {description:type === "personnage" ? "" : html(biography)};
  const flags = {[ID]:{heroLab:{languages}}};
  const powers = rows(node,"powers","power").reduce((total,power) => total+readPower(power,context).built,0);
  let total;
  let breakdown;
  if (type === "personnage") {
    const starting = Math.max(0,integer(attr(resources,"startingpp")));
    const awarded = Math.max(0,integer(attr(resources,"totalpp"),starting)-starting);
    const agility = abilities.get("agility");
    const initiativeBase = integer(attr(child(node,"initiative"),"total"))-integer(attr(agility,"modified"));
    const powerLevel = integer(attr(child(node,"powerlevel"),"value"),integer(attr(resources,"currentpl"),1));
    Object.assign(system,{historique:html(biography),pp:{base:starting,gain:awarded},puissance:powerLevel,
      age:attr(personal,"age"),genre:attr(personal,"gender"),yeux:attr(personal,"eyes"),cheveux:attr(personal,"hair"),
      taille:attr(child(personal,"charheight"),"text"),poids:attr(child(personal,"charweight"),"text"),
      initiative:{base:initiativeBase},
      complications:Object.fromEntries(rows(node,"complications","complication").map((entry,i) =>
        [i,{label:name(entry),description:html(content(entry,"description"))}]))});
    if (normalize(attr(node,"type")) === "minion") flags[ID].minion = true;
    if (normalize(attr(node,"type")) === "villain") flags[ID].characterType = "Villain";
    breakdown = {...readCharacterStats(node,system,context,abilities),powers,advantages:0};
    for (const entry of rows(node,"advantages","advantage")) {
      if (context.grantedAdvantages.has(normalize(name(entry)))) continue;
      const rank = Math.max(0,cost(entry) ?? integer(attr(entry,"ranks"),1));
      breakdown.advantages += rank;
      context.items.push({type:"talent",name:name(entry),img:icon("talent"),
        system:{rang:rank,description:html(content(entry,"description")),
          equipement:/^equipment(?:\b|:)/i.test(name(entry))}});
    }
    readEquipment(node,context);
    total = Object.values(breakdown).reduce((sum,value) => sum+value,0);
  } else {
    const asset = readAssets(node,type,system,context);
    total = powers + asset;
    breakdown = {powers,asset};
  }
  system.attaque = readActions(node,context);
  if (Object.keys(context.equipmentActions).length) flags[ID].equipmentActions = context.equipmentActions;
  const exportedBreakdown = sectionMap(node,"resources","resource");
  for (const [category,value] of Object.entries(breakdown)) {
    const source = integer(attr(exportedBreakdown.get(category),"spent"),null);
    if (source !== null && value !== source && category !== "powers") {
      context.warn("Review "+category+" spending. Foundry calculates "+value+" PP and Hero Lab lists "+source+" PP.");
    }
  }
  const exported = integer(attr(child(node,"powerpoints"),"value"),null);
  flags[ID].heroLab.exportedPoints = exported;
  return {actor:{name:actorName,type,system,flags,ownership:{default:0}},items:context.items,sets:context.sets,
    exported,total,breakdown,warnings:[...warnings],skillNames:context.skillNames,
    children:rows(node,"minions","character").map(childNode => planHeroLabCharacter(childNode,{id,attackTemplate}))};
}

function previewHtml(plans,current) {
  const escape = foundry.utils.escapeHTML;
  const intro = current ?
    "Choose one source character to import into <strong>"+escape(current.name)+"</strong>." :
    "Review points and mappings before creating GM-only Actors.";
  return "<div class=\"mm3cs-hero-lab-preview\"><p>"+intro+"</p>"+
    plans.map(({plan,error,name},index) => {
      if (error) return "<p><strong>"+escape(name)+"</strong> — "+escape(error)+"</p>";
      const summary = entry => {
        const units = entry.actor.type === "personnage" ? "PP" : "EP";
        const exported = entry.exported === null ? "unavailable" : entry.exported+" "+units;
        const delta = entry.exported === null ? "" : " · "+(entry.total-entry.exported >= 0 ? "+" : "")+(entry.total-entry.exported);
        return "<p>"+escape(entry.actor.name)+" · Hero Lab "+exported+" · Foundry "+entry.total+" "+units+delta+"</p>"+
          "<small>"+Object.entries(entry.breakdown).map(([key,value]) => escape(key)+" "+value).join(" · ")+"</small>"+
          (entry.warnings.length ? "<details><summary>"+entry.warnings.length+" to review</summary><ul>"+
            entry.warnings.map(warning => "<li>"+escape(warning)+"</li>").join("")+"</ul></details>" : "")+
          entry.children.map(summary).join("");
      };
      if (current && plan.actor.type !== "personnage") {
        return "<section>"+escape(plan.actor.name)+" is an asset and can be imported with Import to New Actor.</section>";
      }
      const input = current ? 'type="radio" required' : 'type="checkbox" checked';
      return "<section><label><input "+input+" name=\"character\" value=\""+index+"\"> Import "+
        escape(plan.actor.name)+"</label>"+summary(plan)+"</section>";
    }).join("")+"</div>";
}

async function createPlan(plan, created, results) {
  const {attaque,...system} = plan.actor.system;
  const actor = await Actor.implementation.create({...plan.actor,system},{renderSheet:false});
  if (!actor) throw new Error("Foundry did not create "+plan.actor.name+".");
  created.push(actor);
  if (plan.items.length) {
    const items = await actor.createEmbeddedDocuments("Item",plan.items,{keepId:true,render:false});
    if (items.length !== plan.items.length || plan.items.some(item => item._id && !actor.items.get(item._id))) {
      throw new Error("Foundry could not create all of the items with their links.");
    }
  }
  const entries = Object.entries(plan.sets);
  if (entries.length) {
    const current = powerSetTree(actor);
    const next = validatePowerSets(actor,new Map(entries));
    await applyPowerSetState(actor,current,next,entries);
  }
  if (Object.keys(attaque).length) await actor.update({"system.attaque":attaque});
  for (const childPlan of plan.children) {
    const dependent = await createPlan(childPlan,created,results);
    if (dependent.type === "vehicule" || dependent.type === "qg") {
      await linkEquipmentAsset(actor,dependent.uuid,() => game.user.isGM);
    } else await dependent.setFlag(ID,"heroLabParent",actor.uuid);
  }
  const points = actor.type === "personnage" ? actor.system.pp.used : actor.system.cout.total;
  results.push(actor.name+" · "+points+(points === plan.total ? "" : " (preview "+plan.total+")"));
  return actor;
}

export async function openHeroLabImport(sheet,mode = "new") {
  if (!game.user.isGM || importInProgress.has(sheet)) return;
  const current = mode === "current" ? sheet.actor : undefined;
  if (mode === "current") {
    const error = currentActorError(current);
    if (error) return ui.notifications.warn(error);
  }
  importInProgress.add(sheet);
  const {DialogV2} = foundry.applications.api;
  try {
    const file = await DialogV2.prompt({window:{title:"Import Hero Lab XML or Portfolio"},modal:true,rejectClose:false,
      content:'<label>Hero Lab file <input type="file" name="xmlExport" accept=".por,.xml,text/xml,application/xml" required></label>',
      ok:{label:"Preview Import",callback:(_event,button) => button.form.elements.xmlExport.files[0]}});
    if (typeof file?.arrayBuffer !== "function") return;
    const sources = await readHeroLabFile(file);
    const plans = sources.flatMap(({name:entryName,xml}) => {
      let characters;
      try {
        characters = parseHeroLabXml(xml);
      } catch (error) {
        return [{name:entryName,error:error.message}];
      }
      return characters.map(node => {
        try {
          return {plan:planHeroLabCharacter(node,{id:foundry.utils.randomID,attackTemplate:CONFIG.MM3.StdAtk})};
        } catch (error) {
          return {name:name(node) || "Unnamed character",error:error.message};
        }
      });
    });
    const validCharacters = plans.filter(entry => entry.plan && (!current || entry.plan.actor.type === "personnage"));
    const singleSource = current && plans.length === 1 && validCharacters.length === 1;
    const selected = singleSource ? ["0"] : await DialogV2.wait({window:{title:current ? "Choose Source Character" : "Preview Import to New Actor",
      positioned:true,resizable:true},classes:["mm3cs-hero-lab-dialog"],position:{width:620},rejectClose:false,modal:true,
      content:previewHtml(plans,current),buttons:[
        ...(validCharacters.length ? [{action:"import",label:current ? "Review Changes" : "Create Selected Actors",
          callback:(_event,button) => new FormData(button.form).getAll("character")}] : []),
        {action:"cancel",label:"Cancel",callback:() => null}
      ]});
    if (!Array.isArray(selected) || !selected.length || !game.user.isGM) return;
    if (current) {
      const plan = plans[Number(selected[0])]?.plan;
      if (plan?.actor.type === "personnage") await openCurrentActorImport(current,plan,createPlan,() => sheet.render(false));
      return;
    }
    const success = [], failed = [];
    for (const index of selected) {
      const plan = plans[Number(index)]?.plan;
      if (!plan || !game.user.isGM) continue;
      const created = [], results = [];
      try {
        await createPlan(plan,created,results);
        success.push(...results);
      } catch (error) {
        const cleanup = await Promise.allSettled(created.reverse().map(actor => actor.delete()));
        const pending = cleanup.filter(result => result.status === "rejected").length;
        failed.push(plan.actor.name+" — "+error.message+(pending ? " · "+pending+" GM-only Actors need cleanup." : ""));
      }
    }
    const escape = foundry.utils.escapeHTML;
    const list = lines => "<ul>"+lines.map(line => "<li>"+escape(line)+"</li>").join("")+"</ul>";
    await DialogV2.prompt({window:{title:"Hero Lab Import Results"},rejectClose:false,modal:true,
      content:(success.length ? "<h3>Created</h3>"+list(success) : "")+(failed.length ? "<h3>Failed</h3>"+list(failed) : "")});
  } finally {
    importInProgress.delete(sheet);
  }
}
