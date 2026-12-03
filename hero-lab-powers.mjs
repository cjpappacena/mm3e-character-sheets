import {ID} from "./appearance.mjs";
import {effectPricing} from "./arrays.mjs";
import {POWER_EFFECTS} from "./power-effects.mjs";
import {deviceDiscount,groupingArrayCost} from "./power-sets.mjs";

export const MM3 = "mutants-and-masterminds-3e";
export const children = (node,name) => Array.from(node?.children ?? []).filter(child => child.localName === name);
export const child = (node,name) => children(node,name)[0];
export const rows = (node,section,name) => children(child(node,section),name);
export const attr = (node,key) => node?.getAttribute(key)?.trim() ?? "";
export const content = (node,name) => child(node,name)?.textContent.trim() ?? "";
export const normalize = value => value.toLowerCase().replace(/\s+/g," ").trim();
export const integer = (value,fallback = 0) => /^[+-]?\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : fallback;
export const cost = node => integer(attr(child(node,"cost"),"value"),null);
export const name = node => attr(node,"name");
export const yes = (node,key) => attr(node,key) === "yes";
export const icon = type => "systems/"+MM3+"/assets/icons/"+type+".svg";
const escape = value => value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
export const html = value => value ? value.split(/\r?\n\s*\r?\n/).map(paragraph =>
  "<p>"+escape(paragraph).replace(/\r?\n/g,"<br>")+"</p>").join("") : "";

export const DEFENSES = {dodge:"esquive",parry:"parade",fortitude:"vigueur",toughness:"robustesse",will:"volonte"};
export const ABILITIES = {strength:"force",stamina:"endurance",agility:"agilite",dexterity:"dexterite",
  fighting:"combativite",intellect:"intelligence",awareness:"sensibilite",presence:"presence"};
const GROWTH_SKILLS = {intimidation:"intimidation",stealth:"discretion"};
const EFFECT_NAMES = [...POWER_EFFECTS.map(effect => [effect.name,effect]),
  ["Force Field",{...POWER_EFFECTS.find(effect => effect.name === "Protection"),duration:"prolonge"}]]
  .sort(([a],[b]) => b.length-a.length);
const RANGES = {personal:"personnelle",close:"contact",ranged:"distance",perception:"perception",rank:"rang"};
const DURATIONS = {instant:"instantane",sustained:"prolonge",continuous:"continu",concentration:"concentration",permanent:"permanent"};
const EXTRA_RATE = new Set(["area","cumulative","damaging","effortless","extra condition","impervious","increased duration",
  "increased range","multiattack","penetrating","reflect","concentration","selective","contagious","aura","alternate resistance"]);
const FLAW_RATE = new Set(["activation","check required","concentration","diminished range","distracting","fades",
  "feedback","grab-based","inaccurate","limited","limited degree","limited direction","limited to one type","reduced range",
  "sense-dependent","side effect","tiring","uncontrolled","unreliable","increased action"]);
const EXTRA_FLAT = new Set(["accurate","extended range","feature","indirect","insidious","precise","reach","redirection",
  "ricochet","subtle","triggered","reversible","incurable","innate","split","improved critical"]);
const FLAW_FLAT = new Set(["activation","check required","diminished range","inaccurate","quirk","noticeable"]);
const ZERO_COST = new Set(["sustained","linked","strength-based"]);

const effectLabel = label => normalize(label.split(":").at(-1)).replace(/\s+\d+\+\d+$/,"");

function powerEffect(label) {
  const text = effectLabel(label);
  if (/^enhanced (strength|stamina|agility|dexterity|fighting|intellect|awareness|presence)(?: \d+)?$/.test(text)) {
    return POWER_EFFECTS.find(effect => effect.name === "Enhanced Trait");
  }
  return EFFECT_NAMES.find(([key]) => new RegExp("(?:^|\\s)"+normalize(key)+"(?:\\s+\\d+)?$").test(text))?.[1];
}

function addModifier(entries, label, description, signed, flat, coverage, zeroSign = 1) {
  const value = Math.abs(signed);
  entries.push({name:label,sign:signed === 0 ? zeroSign : Math.sign(signed),description,flat,value,coverage});
}

function readModifiers(node, effect, rank, warn) {
  const modifiers = [];
  let range = effect?.range ?? "personnelle";
  let duration = effect?.duration ?? "instantane";
  for (const [section,tag,sign] of [["extras","extra",1],["flaws","flaw",-1]]) {
    for (const item of rows(node,section,tag)) {
      const label = name(item);
      const key = normalize(label).split(/[:(]/)[0].trim();
      const count = Math.max(1,integer(attr(item,"ranks"),1));
      const info = normalize(attr(item,"info") || label.match(/\(([^)]+)\)/)?.[1] || "").replace(/\s*\[.*?\]$/,"");
      if (key === "linked" || key === "stacks with") continue;
      const flat = sign === 1 ? EXTRA_FLAT.has(key) : FLAW_FLAT.has(key);
      let rate = sign === 1 && EXTRA_RATE.has(key) || sign === -1 && FLAW_RATE.has(key) ? 1 : null;
      if (key === "progressive") rate = 2;
      if (key === "sensory link") rate = 1;
      if (key === "alternate resistance" && info === "toughness" && effect?.name === "Damage") rate = 0;
      if (key === "alternate resistance" && info === "dodge" && effect?.name === "Affliction") rate = 0;
      if (ZERO_COST.has(key)) rate = 0;
      if (key === "sustained") duration = "prolonge";
      if (key === "permanent" && effect?.name === "Growth") {
        duration = "permanent";
        rate = 0;
      }
      if (["reduced range","increased range"].includes(key) && Object.hasOwn(RANGES,info)) range = RANGES[info];
      if (key === "increased duration" && Object.hasOwn(DURATIONS,info)) duration = DURATIONS[info];
      if (key === "concentration") duration = "concentration";
      if (key === "impervious" && attr(item,"ranks") && count < rank) {
        addModifier(modifiers,label,content(item,"description"),sign*count,true,{mode:"partial",rank:count,unitCost:1});
      } else if (flat) {
        addModifier(modifiers,label,content(item,"description"),sign*count,true);
      } else if (rate !== null) {
        const steps = ["area","increased range","increased duration"].includes(key) ? count : 1;
        addModifier(modifiers,label,content(item,"description"),sign*rate*steps,false,undefined,sign);
      } else {
        addModifier(modifiers,label,content(item,"description"),0,true,undefined,sign);
        warn(label+" needs a modifier-cost review.");
      }
    }
  }
  if (/^\d+\/\d+\/\d+/.test(attr(node,"range")) && range === "contact") range = "distance";
  return {modifiers,range,duration};
}

function modifierData(modifiers) {
  const extras = {}, defauts = {};
  for (const modifier of modifiers) {
    const {name,sign,description,value,flat,coverage} = modifier;
    const target = sign < 0 ? defauts : extras;
    target[Object.keys(target).length] = {name,data:{description:html(description),cout:{value,fixe:flat,rang:!flat}},
      ...(coverage ? {rankCoverage:coverage} : {})};
  }
  return {extras,defauts};
}

function summarizedCost(node) {
  const match = attr(node,"summary").match(/\b(\d+)\/(\d+)\s+PP,\s*([+-]?\d+)\/r(?:([+-]\d+))?\]/i);
  if (match) return {used:Number(match[1]),pool:Number(match[2]),rate:Number(match[3]),flat:Number(match[4] ?? 0)};
}

function growthBonuses(node,rank,lacksStamina,warn) {
  if (!rank) return [];
  if (!/^growth(?: \d+)?$/.test(effectLabel(name(node)))) {
    warn("Review the Growth variant and apply its adjustments manually.");
    return [];
  }
  const size = Math.floor(rank/4);
  const speed = Math.floor(rank/8);
  warn("Adjust "+(size ? "size (+"+size+") and " : "")+"mass (+"+rank+") ranks manually while Growth is active.");
  if (speed) warn("Adjust ground Speed by +"+speed+" rank"+(speed === 1 ? "" : "s")+" while Growth is active.");
  return [["strength",rank],[lacksStamina ? "toughness" : "stamina",rank],
    ["dodge",-Math.ceil(rank/2)],["parry",-Math.ceil(rank/2)],
    ["intimidation",Math.floor(rank/2)],["stealth",-rank]];
}

function addTraitEffects(item,node,effect,rank,context,warn) {
  const growth = effect?.name === "Growth";
  const bonuses = new Map(growth ? growthBonuses(node,rank,context.lacksStamina,warn) : []);
  if (effect?.name === "Protection" && rank > 0) bonuses.set("toughness",rank);
  const ability = enhancedAbility(node);
  if (ability && rank > 0) bonuses.set(ability,rank);
  for (const trait of rows(node,"traitmods","traitmod")) {
    const traitName = normalize(name(trait));
    const amount = integer(attr(trait,"bonus"),null);
    if ((Object.hasOwn(DEFENSES,traitName) || Object.hasOwn(ABILITIES,traitName) ||
        (growth && Object.hasOwn(GROWTH_SKILLS,traitName))) && amount !== null) {
      bonuses.set(traitName,amount);
    } else warn("Review power-granted trait "+name(trait)+".");
  }
  const changes = [...bonuses].flatMap(([key,value]) => {
    if (!value) return [];
    const target = DEFENSES[key] ? "system.defense."+DEFENSES[key] :
      ABILITIES[key] ? "system.caracteristique."+ABILITIES[key] : "system.competence."+GROWTH_SKILLS[key];
    if (yes(node,"dynamic")) {
      if (!rank || !Number.isInteger(value/rank)) {
        warn("Review how "+key+" should scale with an allocated rank.");
        bonuses.delete(key);
        return [];
      }
      return [{key:target+".ranks."+item._id,mode:2,value:String(value/rank)}];
    }
    return [{key:target+".bonuses",mode:2,value:String(value)}];
  });
  if (changes.length || item.system.duree !== "permanent") {
    item.system.listEffectsVariantes = {e0:"Base"};
    item.system.effectsVarianteSelected = "e0";
    item.effects = [{name:item.name,transfer:true,disabled:!item.system.activate,changes,flags:{[MM3]:{variante:"e0"}}}];
  }
  return Object.fromEntries(bonuses);
}

function enhancedAbility(node) {
  const entry = rows(node,"elements","element").find(element => /^ability:/i.test(name(element)));
  const ability = normalize(attr(entry,"info") || name(node).match(/:\s*Enhanced ([a-z]+)\s+\d+$/i)?.[1] || "");
  return Object.hasOwn(ABILITIES,ability) ? ability : "";
}

export function powerPreview(node, context, expected = cost(node)) {
  const label = name(node);
  const stacking = integer(attr(node,"summary").match(/\[Stacking ranks:\s*(\+\d+)\]/i)?.[1] ?? "");
  const rank = Math.max(0,integer(attr(node,"ranks"))-stacking);
  const effect = powerEffect(label);
  const warn = message => context.warn(label+" — "+message);
  const {modifiers,range,duration} = readModifiers(node,effect,rank,warn);
  const chained = rows(node,"chainedadvantages","chainedadvantage");
  for (const entry of chained) {
    const benefit = name(entry);
    const paid = context.advantageCosts.get(normalize(benefit));
    context.grantedAdvantages.add(normalize(benefit));
    if (paid > 0) addModifier(modifiers,"Granted advantage — "+benefit,"Hero Lab attached this advantage to the power.",paid,true);
    warn("Granted advantage "+benefit+" is listed on the power for GM review.");
  }
  const printed = summarizedCost(node);
  let base = effect?.cost;
  if (effect?.name === "Enhanced Trait") {
    // Hero Lab pools generic Enhanced Trait ranks in points. Named ability ranks are the actual increases.
    if (/\benhanced trait(?: \d+)?$/.test(effectLabel(label))) base = 1;
    else if (enhancedAbility(node)) base = 2;
  }
  if (base == null) {
    base = 1;
    warn("Review the base effect or base PP rate.");
  }
  if (printed) {
    const total = flat => modifiers.filter(m => m.flat === flat).reduce((sum,m) => sum+m.sign*m.value,0);
    const rateDifference = printed.rate - base - total(false);
    const flatDifference = printed.flat - total(true);
    if (rateDifference || flatDifference) warn("The export gives a combined PP rate. Review how that rate is assigned to modifiers.");
    if (rateDifference) addModifier(modifiers,"Hero Lab rate adjustment","Explicit rate in the export’s Dynamic summary.",rateDifference,false);
    if (flatDifference) addModifier(modifiers,"Hero Lab flat adjustment","Explicit flat cost in the export’s Dynamic summary.",flatDifference,true);
  }
  const notes = [content(node,"usernotes"),attr(node,"summary"),
    ...rows(node,"options","option").map(name),...rows(node,"elements","element").map(name)].filter(Boolean).join("\n\n");
  const itemLabel = stacking ? label.replace(/\d+\+\d+$/,String(rank)) : label;
  const item = {_id:context.id(),name:itemLabel,type:"pouvoir",img:icon("pouvoir"),
    system:{activate:attr(node,"active") !== "no",type:effect?.type ?? "generaux",action:effect?.action ?? "aucune",
      portee:range,duree:duration,effetsprincipaux:effect?.name ?? label,effets:html(content(node,"description")),notes:html(notes),
      cout:{rang:rank,parrang:base},...modifierData(modifiers),
      descripteurs:Object.fromEntries(rows(node,"descriptors","descriptor").map((d,i) => [i,name(d) || d.textContent.trim()]))},
    flags:{[ID]:{baseEffect:effect?.name ?? ""}}};
  const bonuses = addTraitEffects(item,node,effect,rank,context,warn);
  const built = effectPricing({system:item.system,getFlag:()=>undefined}).cost;
  if (expected !== null && built !== expected) warn("Built "+built+" PP. Hero Lab gives "+expected+" PP for this effect.");
  context.items.push(item);
  const result = {id:item._id,item,node,name:label,built,printed,bonuses,
    canBeArrayOption:duration !== "permanent"};
  context.effects.push(result);
  return result;
}

function setGroup(node,context,options,mode,primary,expected) {
  const id = "set-"+context.id();
  const label = name(node);
  if ((mode === "array" || mode === "dynamic") && options.some(option => !option.canBeArrayOption)) {
    context.warn(label+" — Review the exported array. An option contains a permanent effect or another array, so the components were imported as a Power Set.");
    mode = "bundle";
  }
  if (mode === "linked" && options.some(option => !option.item)) {
    context.warn(label+" — Review this Linked Power. Its nested groupings were preserved in a Power Set.");
    mode = "bundle";
  }
  const record = {name:label,mode,members:options.map(option => option.id)};
  if (mode === "array") {
    record.primary = primary?.id ?? "";
    record.selected = options.find(option => yes(option.node,"active"))?.id ?? record.primary;
  }
  if (mode === "dynamic") {
    record.primary = primary?.id ?? "";
    record.ranks = {};
    const marked = options.filter(option => yes(option.node,"active"));
    for (const option of options) {
      let rank = integer(attr(option.node,"summary").match(/\[(\d+) active\b/)?.[1] ?? "");
      if (!/\[\d+ active\b/.test(attr(option.node,"summary")) && marked.includes(option)) {
        const {used,rate,flat} = option.printed ?? {};
        const inferred = (used-flat)/rate;
        if (marked.length === 1 && Number.isInteger(inferred) && inferred > 0 && inferred <= (option.item?.system.cout.rang ?? 0)) {
          rank = inferred;
        } else context.warn(label+" — Review the starting rank for "+option.name+".");
      }
      if (rank > 0) record.ranks[option.id] = rank;
    }
  }
  context.sets[id] = record;
  const array = mode === "array" || mode === "dynamic";
  const highest = Math.max(0,...options.map(option => option.built));
  const subtotal = array ? groupingArrayCost(mode,highest,options.length) : options.reduce((sum,option) => sum+option.built,0);
  const device = [attr(node,"summary").split(/[,;]/)[0],...rows(node,"flaws","flaw").map(name)]
    .map(normalize).find(value => value === "removable" || value === "easily removable");
  if (device) {
    const type = device === "removable" ? "removable" : "easilyRemovable";
    const sourceSubtotal = options.every(option => cost(option.node) !== null) && !array ?
      options.reduce((sum,option) => sum+cost(option.node),0) : subtotal;
    const heroLab = {type,rounding:"heroLab"};
    const rulebook = {type,rounding:"rulebook"};
    record.flaw = sourceSubtotal-deviceDiscount(sourceSubtotal,heroLab) === cost(node) ? heroLab : rulebook;
    const rulebookTotal = subtotal-deviceDiscount(subtotal,rulebook);
    const chosenTotal = subtotal-deviceDiscount(subtotal,record.flaw);
    if (chosenTotal !== rulebookTotal) context.warn(label+" — "+chosenTotal+" PP with Hero Lab rounding, or "+rulebookTotal+" PP with rulebook rounding.");
  }
  const built = subtotal-deviceDiscount(subtotal,record.flaw);
  if (expected !== null && expected !== built) context.warn(label+" — "+built+" PP under this sheet’s pricing. Hero Lab gives "+expected+" PP.");
  if (mode === "linked") context.linked.push({id,options});
  return {id,node,name:label,built,canBeArrayOption:!array && options.every(option => option.canBeArrayOption)};
}

function matchedLinkedArea(node,members) {
  if (cost(node) !== 1 || members.length !== 2) return false;
  const effects = members.map(member => powerEffect(name(member))?.name);
  if (!effects.includes("Damage") || !effects.includes("Affliction")) return false;
  const areas = members.map(member => rows(member,"extras","extra").find(extra => /^area\b/i.test(name(extra))));
  return areas.every(Boolean) && normalize(name(areas[0])) === normalize(name(areas[1]));
}

export function readPower(node,context,expected = cost(node),includeAlternates = true) {
  const attached = includeAlternates ? rows(node,"alternatepowers","power") : [];
  if (attached.length) {
    const dynamic = yes(node,"dynamic") || attached.some(entry => yes(entry,"dynamic"));
    const fee = dynamic ? 2 : 1;
    const primaryCost = expected === null ? null : expected - attached.length*fee - (dynamic ? 1 : 0);
    const primary = readPower(node,context,primaryCost,false);
    const alternatives = attached.map(entry => readPower(entry,context,null));
    return setGroup(node,context,[primary,...alternatives],dynamic ? "dynamic" : "array",primary,expected);
  }
  const members = rows(node,"otherpowers","power");
  if (!members.length) return powerPreview(node,context,expected);
  const dynamic = members.some(entry => yes(entry,"dynamic"));
  const paidCandidates = members.filter(entry => (cost(entry) ?? 0) > (dynamic ? 2 : 1));
  const primary = paidCandidates.length === 1 ? paidCandidates[0] : undefined;
  const standard = !dynamic && primary && members.length > 1 && members.every(entry => entry === primary || cost(entry) === 1) &&
    expected === cost(primary)+members.length-1;
  const explicitLink = yes(node,"linked") || members.some(entry => rows(entry,"extras","extra")
    .some(extra => /^linked(?:\s*:|$)/i.test(name(extra))));
  const inferredLink = !explicitLink && matchedLinkedArea(node,members);
  const linked = !dynamic && !standard && (explicitLink || inferredLink);
  if (linked && inferredLink) context.warn(name(node)+" — Linked Damage + Affliction inferred from matching Area effects. Review the Action.");
  const options = members.map(entry => readPower(entry,context,dynamic || standard ?
    (entry === primary ? cost(entry) - (dynamic ? 1 : 0) : null) : cost(entry)));
  return setGroup(node,context,options,dynamic ? "dynamic" : standard ? "array" : linked ? "linked" : "bundle",
    options.find(option => option.node === primary),expected);
}
