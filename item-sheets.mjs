import {POWER_EFFECTS} from "./power-effects.mjs";
import {ID,PALETTES,THEMES} from "./appearance.mjs";
import {powerProfile} from "./action-generation.mjs";
import {ARRAY_TYPES,ARRAY_ROLES,arrayBases,arrayMembers,arrayRole,inPowerSet,powerPricing} from "./arrays.mjs";
import {expandOrOpen} from "./expand-or-open.mjs";
import {guardTokenSheet} from "./token-sheet-lifecycle.mjs";
import {rankCoverage,syncNativeModifierCosts} from "./modifier-pricing.mjs";
import {powerSetTree} from "./power-sets.mjs";
import {addNumberSteppers} from "./number-steppers.mjs";
import {saveActiveEditors,withTextEditorLayout} from "./text-editors.mjs";

const SYSTEM = "mutants-and-masterminds-3e";
const TYPES = {talent:"Advantage",equipement:"Equipment",modificateur:"Modifier",pouvoir:"Power"};
const MODIFIERS = {extras:"Extra",defauts:"Flaw"};
const MODES = {bonuses:"Add",ranks:"Add per rank",surcharge:"Replace",surchargeranks:"Replace per rank"};
const STRUCTURE_PRESETS = {"Array":"standard","Dynamic Array":"dynamic","Linked Power":"linked"};
const BASIS = {flat:"Flat",rank:"Per Power Rank"};
const SCOPED_BASIS = {partial:"Some Power Ranks",independent:"Independent Ranks"};
const APPLIED_BASIS = {...BASIS,...SCOPED_BASIS};
const fields = {type:["Category","types"],action:["Action","actions"],portee:["Range","portees"],duree:["Duration","durees"]};
const entries = obj => Object.entries(obj ?? {});
const options = (values,selected) => entries(values).map(([key,label]) => ({key,label,selected:key === selected}));
const nextIndex = obj => Math.max(0,...Object.keys(obj ?? {}).map(Number).filter(Number.isFinite))+1;
const costBasis = cout => cout?.fixe === false ? "rank" : "flat";
const signedCost = (value, flaw) => {
  const magnitude = Math.abs(value ?? 0);
  return magnitude ? (flaw ? "-" : "+")+magnitude : "0";
};
const clean = html => foundry.utils.cleanHTML(html ?? "");
const number = (value, minimum = -Infinity, integer = false) => {
  const result = Number(value);
  if (String(value).trim() === "" || !Number.isFinite(result) || result < minimum || (integer && !Number.isInteger(result))) {
    throw new Error("Enter a valid cost or rank.");
  }
  return result;
};
const localized = values => Object.fromEntries(entries(values).map(([key,label]) => [key,game.i18n.localize(label)]));

function transferCost(cout, basis) {
  return {...cout,fixe:basis === "flat",rang:basis === "rank"};
}

function newModifier(power, group, source) {
  const index = nextIndex(power.system[group]);
  const data = source ? source.toObject().system : {description:"",cout:{fixe:true,rang:false,value:0}};
  // MM3 subtracts the value of a flaw after reading this magnitude.
  data.cout.value = Math.abs(data.cout.value);
  const row = {name:source?.name ?? "",data};
  if (source) row.sourceUuid = source.uuid;
  if (source?.getFlag(ID,"rankedModifier")) row.rankInfo = {rank:1,unitCost:data.cout.value};
  return {["system."+group+"."+index]:row};
}

async function removeAppliedModifier(power,group,index,canRemove,version) {
  if (power.type !== "pouvoir" || !Object.hasOwn(MODIFIERS,group) || !canRemove()) return false;
  const entry = power.system[group]?.[index];
  if (!entry) return false;
  const expected = version ?? JSON.stringify(entry);
  const escape = foundry.utils.escapeHTML;
  const confirmed = await foundry.applications.api.DialogV2.confirm({
    window:{title:"Remove from Power"},rejectClose:false,
    content:"<p>Remove <strong>"+escape(entry.name || MODIFIERS[group])+"</strong> from "+escape(power.name)+"?</p>",
    yes:{label:"Remove"},no:{label:"Cancel"}
  });
  if (confirmed !== true || !canRemove()) return false;
  if (JSON.stringify(power.system[group]?.[index]) !== expected) {
    throw new Error("The applied modifier changed. Review it before removing it.");
  }
  await power.update({["system."+group+".-="+index]:null});
  return true;
}

function effectPath(key) {
  const match = /^(.*)\.(bonuses|surcharge|surchargeranks|ranks)(?:\.[^.]+)?$/.exec(key);
  return match ? {trait:match[1],mode:match[2]} : {trait:"",mode:"bonuses"};
}

function effectsData(item) {
  const traits = localized(CONFIG.MM3.listmods);
  return [...item.effects].map(effect => ({
    id:effect.id,name:effect.name,disabled:effect.disabled,
    namedVariant:/^e[1-9]\d*$/.test(effect.flags?.[SYSTEM]?.variante ?? ""),
    changes:effect.changes.map((change,index) => {
      const {trait,mode} = effectPath(change.key);
      return {index, label:traits[trait] ?? change.key ?? "",mode:MODES[mode],value:change.value,
        supported:!change.key || Object.hasOwn(traits,trait),
        traits:options(traits,trait),modes:options(MODES,mode)};
    })
  }));
}

function preparePower(item) {
  const s = item.system;
  const pricing = powerPricing(item);
  const {type,role,isMember,linkedBase,perRank,flat,rate,dynamicSurcharge} = pricing;
  const parents = arrayBases(item).filter(base => role !== "dynamic" || base.getFlag(ID,"arrayType") !== "standard");
  const listed = POWER_EFFECTS.find(effect => effect.name === item.getFlag(ID,"baseEffect"));
  const linkedPower = !!item.getFlag(ID,"linkedPower");
  const structure = !isMember && type !== "none" ? (type === "dynamic" ? "Dynamic Array" : "Array") :
    linkedPower ? "Linked Power" : "";
  const selectedPreset = listed?.name ?? structure;
  const adjustment = value => signedCost(value,value < 0);
  const savedMisc = s.cout.divers ?? 0;
  const scopedCosts = new Map(pricing.nativeCosts.map(({group,index,value}) => [group+"."+index,value]));
  const grouped = inPowerSet(item);
  const setArray = grouped && powerSetTree(item.actor).uses.get(item.id)?.array.name;
  return {
    ...pricing, structure, grouped, setArray, baseEffect:listed?.name ?? "", selectedPreset, showSetupRank:!structure,
    catalog:[...(grouped ? [] : Object.keys(STRUCTURE_PRESETS)),...POWER_EFFECTS.map(effect => effect.name)]
      .map(name => ({name,selected:name === selectedPreset})),
    variableCost:listed?.cost === null,
    effectLabel:s.effetsprincipaux, attributes:entries(fields).map(([key,[label,name]]) => {
      const choices = localized(CONFIG.MM3.pouvoirs[name]);
      return {key,label,value:choices[s[key]] ?? s[key],options:options(choices,s[key])};
    }),
    rank:s.cout.rang, baseCost:s.cout.parrang, effectiveRate:rate,
    perRankAdjustment:adjustment(perRank),flatAdjustment:adjustment(flat),
    partialAdjustment:adjustment(pricing.partial),independentAdjustment:adjustment(pricing.independent),
    savedMisc, miscAdjustment:adjustment(pricing.misc),miscNote:item.getFlag(ID,"miscPPNote"),
    pendingMisc:!!savedMisc && !item.getFlag(ID,"useMiscPP"),
    primaryOptions:pricing.poolOnly ? pricing.primaryChoices.map(member => ({
      ...member,selected:member.id === pricing.configuredPrimary?.id
    })) : [],
    automaticPrimary:!pricing.configuredPrimary,
    dynamicAdjustment:dynamicSurcharge ? adjustment(dynamicSurcharge) : "",
    typeLabel:ARRAY_TYPES[type], types:options(ARRAY_TYPES,type),
    roleLabel:ARRAY_ROLES[role], roles:options({...ARRAY_ROLES,base:type === "none" ? "Standalone" : ARRAY_ROLES.base},role),
    baseName:linkedBase?.name,
    linkedPower, parentOptions:options(Object.fromEntries(parents.map(power => [power.id,power.name])),s.link || ""),
    descriptors:entries(s.descripteurs).map(([index,value]) => ({index,value})),
    variants:options({e0:"Base",...Object.fromEntries(entries(s.listEffectsVariantes).filter(([key]) => key !== "e0"))},
      s.effectsVarianteSelected || (Object.keys(s.listEffectsVariantes ?? {})[0] ?? "e0")),
    unregisteredBase:!Object.hasOwn(s.listEffectsVariantes ?? {},"e0") &&
      [...item.effects].some(effect => effect.getFlag(SYSTEM,"variante") === "e0"),
    groups:entries(MODIFIERS).map(([key,label]) => ({
      key,label, rows:entries(s[key]).map(([index,entry]) => {
        const cout = entry.data?.cout ?? {};
        const coverage = rankCoverage(entry);
        const basis = coverage?.mode ?? costBasis(cout);
        const partial = basis === "partial";
        const covered = partial ? Math.max(0,Math.min(coverage.rank,(s.cout.rang ?? 0)-coverage.first+1)) : undefined;
        const flaw = key === "defauts";
        return {index,key,name:entry.name,displayName:entry.name || label,section:"modifier-"+key+"-"+index,
          description:clean(entry.data?.description),ranked:!!(coverage || entry.rankInfo),scoped:!!coverage,partial,
          rank:coverage?.rank ?? entry.rankInfo?.rank ?? 1,first:coverage?.first,
          last:partial ? coverage.first+coverage.rank-1 : undefined,covered,
          partialWarning:partial && covered < coverage.rank,
          flaw,unit:(flaw ? -1 : 1)*Math.abs(coverage?.unitCost ?? entry.rankInfo?.unitCost ?? cout.value ?? 0),
          cost:signedCost(scopedCosts.get(key+"."+index) ?? cout.value,flaw),
          basis:APPLIED_BASIS[basis],basisChoices:options(APPLIED_BASIS,basis)};
      })
    }))
  };
}

Hooks.once("init", () => {
  if (game.system.id !== SYSTEM) return;
  Hooks.on("preUpdateItem",syncNativeModifierCosts);
  const templates = foundry.applications.handlebars.loadTemplates({
    "mm3cs-item-effects":"modules/"+ID+"/templates/item-effects.hbs"
  });

  // Retain the legacy ItemSheet header API used by the Extensions controls.
  class MM3ItemSheet extends withTextEditorLayout(ItemSheet) {
    #unlocked = false;
    #showMisc = false;
    #sections = new Map();
    #appliedModifier;

    constructor(item,options = {}) {
      const {appliedModifier,...sheetOptions} = options;
      super(item,sheetOptions);
      this.#appliedModifier = appliedModifier;
    }

    get unlocked() {
      return this.isEditable && this.#unlocked;
    }

    openUnlocked() {
      this.#unlocked = this.isEditable;
      return this.render(true);
    }

    get contextActor() {
      return this.#appliedModifier?.power.actor;
    }

    static get defaultOptions() {
      return foundry.utils.mergeObject(super.defaultOptions,{
        classes:["sheet","item","mm3cs"],template:"modules/"+ID+"/templates/item.hbs",
        width:590,height:620,resizable:true,submitOnChange:false,closeOnSubmit:false,
        dragDrop:[{dropSelector:".mm3cs-applied, .mm3cs-equipment-profiles"}]
      });
    }

    async getData() {
      await templates;
      const item = this.item;
      const s = item.system;
      const type = item.type;
      const actorPalette = item.actor?.getFlag(ID,"palette");
      const itemPalette = item.getFlag(ID,"palette");
      const inheritedPalette = Object.hasOwn(PALETTES,actorPalette) ? actorPalette : "teal";
      const inheritedTheme = item.actor?.getFlag(ID,"theme") === "light" ? "light" : "dark";
      const itemTheme = item.getFlag(ID,"theme");
      const description = clean(type === "pouvoir" ? s.notes : s.description);
      const details = clean(s.effets);
      const enrich = content => foundry.applications.ux.TextEditor.enrichHTML(content,{relativeTo:item,secrets:item.isOwner});
      const [descriptionHTML,detailsHTML] = this.unlocked ? ["",""] : await Promise.all([enrich(description),enrich(details)]);
      const powerData = type === "pouvoir" ? preparePower(item) : null;
      const applied = this.#appliedModifier;
      const coverage = applied && rankCoverage(applied.power.system[applied.group]?.[applied.index] ?? {});
      if (powerData) {
        await Promise.all(powerData.groups.flatMap(group => group.rows.map(async row => {
          row.open = this.#sections.get(row.section) ?? false;
          if (row.description) row.descriptionHTML = await enrich(row.description);
        })));
      }
      return {
        id:item.id,name:item.name,img:item.img,label:TYPES[type],editable:this.isEditable,unlocked:this.unlocked,
        palette:Object.hasOwn(PALETTES,itemPalette) ? itemPalette : inheritedPalette,
        paletteChoices:options({"":item.actor ? "Actor palette ("+PALETTES[inheritedPalette]+")" : "Default (Teal)",...PALETTES},itemPalette ?? ""),
        theme:Object.hasOwn(THEMES,itemTheme) ? itemTheme : inheritedTheme,
        themeChoices:options({"":item.actor ? "Actor theme ("+THEMES[inheritedTheme]+")" : "Default (Dark)",...THEMES},itemTheme ?? ""),
        description,descriptionHTML,details,detailsHTML,showMisc:this.unlocked && this.#showMisc,
        advantage:type === "talent", equipment:type === "equipement",modifier:type === "modificateur",power:type === "pouvoir",
        rank:type === "talent" ? s.rang ?? 1 : s.rang, grantsEquipment:s.equipement,epGranted:s.equipement ? (s.rang ?? 1)*5 : 0,epCost:s.cout,
        equipmentProfiles:type === "equipement" ? item.getFlag(ID,"powerProfiles") ?? [] : [],
        modifierTypes:options({extra:"Extra",defaut:"Flaw"},s.type),
        modifierType:s.type === "defaut" ? "Flaw" : "Extra",flaw:s.type === "defaut",cost:signedCost(s.cout?.value,s.type === "defaut"),
        costInput:(s.type === "defaut" ? -1 : 1)*Math.abs(s.cout?.value ?? 0),basis:BASIS[costBasis(s.cout)],
        basisChoices:options(BASIS,costBasis(s.cout)),ranked:item.getFlag(ID,"rankedModifier"),appliedBasis:coverage && SCOPED_BASIS[coverage.mode],
        manualDiscount:type === "modificateur" && /^(easily removable|facilement amovible)$/i.test(item.name),
        appliedModifier:applied && {power:applied.power.name,source:!!applied.sourceUuid,removable:applied.canRemove()},
        powerData,
        effects:effectsData(item), effectCount:[...item.effects].reduce((count,effect) => count+effect.changes.length,0),
        openEffects:this.#sections.get("effects") ?? false,openApplied:this.#sections.get("applied") ?? true,
        openCost:this.#sections.get("cost") ?? true,
        openArray:this.#sections.get("array") ?? !!powerData?.isMember
      };
    }

    async _updateObject(event,formData) {
      // Applied modifiers are saved exclusively through their owning Power.
      if (this.#appliedModifier) return;
      return super._updateObject(event,formData);
    }

    async close(options) {
      await super.close(options);
      this.#sections.clear();
    }

    _canDragDrop() {
      return this.unlocked && ["pouvoir","equipement"].includes(this.item.type);
    }

    async _onDrop(event) {
      if (!this._canDragDrop()) return;
      const data = foundry.applications.ux.TextEditor.getDragEventData(event);
      if (data?.type !== "Item") return;
      try {
        const source = await foundry.documents.Item.fromDropData(data);
        if (!this._canDragDrop()) return;
        if (this.item.type === "equipement") {
          if (source?.type !== "pouvoir") return;
          const profile = powerProfile(source);
          if (!profile) return ui.notifications.warn("Choose a Damage or Affliction power with a rank and attack range.");
          const profiles = this.item.getFlag(ID,"powerProfiles") ?? [];
          await this.item.setFlag(ID,"powerProfiles",[...profiles.filter(entry => entry.uuid !== profile.uuid),profile]);
          return;
        }
        const group = source?.system.type+"s";
        if (source?.type === "modificateur" && Object.hasOwn(MODIFIERS,group)) {
          this.#sections.set("applied",true);
          await this.item.update(newModifier(this.item,group,source));
        }
      } catch (error) {
        ui.notifications.error(error.message);
      }
    }

    activateListeners(html) {
      super.activateListeners(html);
      const root = html[0];
      guardTokenSheet(this,root);
      addNumberSteppers(root);
      root.addEventListener("toggle",event => {
        const section = event.target.dataset?.section;
        if (section && root.isConnected) this.#sections.set(section,event.target.open);
      },true);
      const openModifier = control => {
        void this.#openAppliedModifier(control.dataset.group,control.dataset.index)
          .catch(error => ui.notifications.error(error.message));
      };
      expandOrOpen(root,"summary[data-applied-modifier]",openModifier);
      root.addEventListener("click",event => {
        const control = event.target.closest("button[data-item-command]");
        if (!control) return;
        if (control.dataset.itemCommand === "remove-modifier") event.preventDefault();
        if (control.dataset.itemCommand === "open-applied-modifier") return openModifier(control);
        if (this.#appliedModifier && ["open-modifier-source","remove-applied-modifier"].includes(control.dataset.itemCommand)) {
          control.disabled = true;
          void this.#manageAppliedModifier(control.dataset.itemCommand).catch(error => ui.notifications.error(error.message)).finally(() => {
            if (control.isConnected) control.disabled = false;
          });
          return;
        }
        if (!this.isEditable) return;
        const run = async () => {
          if (control.dataset.itemCommand === "lock") {
            if (this.unlocked) await saveActiveEditors(this);
            this.#unlocked = !this.#unlocked;
            this.#showMisc = false;
            return this.render(false);
          }
          if (this.unlocked) return this.#command(control,root);
        };
        control.disabled = true;
        void run().catch(error => ui.notifications.error(error.message)).finally(() => {
          if (control.isConnected) control.disabled = false;
        });
      });
      if (!this.unlocked) return;
      const search = root.querySelector("[data-base-effect-search]");
      const choices = root.querySelector("[data-base-effect]");
      if (search && choices) {
        const filter = () => {
          const query = search.value.trim().toLowerCase();
          for (const option of choices.options) option.hidden = !option.value.toLowerCase().includes(query);
          const match = [...choices.options].find(option => option.value.toLowerCase() === query);
          if (match) choices.value = match.value;
          else if (choices.selectedOptions[0]?.hidden) choices.selectedIndex = -1;
          root.querySelector("[data-no-base-effects]").hidden = [...choices.options].some(option => !option.hidden);
        };
        search.addEventListener("input",filter);
        choices.addEventListener("dblclick",() => {
          const selected = choices.selectedOptions[0];
          if (selected && !selected.hidden) {
            root.querySelector('[data-item-command="apply-preset"]')?.click();
          }
        });
        search.addEventListener("keydown",event => {
          if (!["ArrowDown","Enter"].includes(event.key) || event.isComposing) return;
          event.preventDefault();
          if (choices.selectedIndex < 0) choices.value = [...choices.options].find(option => !option.hidden)?.value ?? "";
          choices.focus();
        });
      }
      const saveField = input => {
        void this.#change(input).catch(error => {
          ui.notifications.warn(error.message);
          this.render(false);
        });
      };
      html.find("[data-item-field]").on("change",event => {
        event.stopPropagation();
        if (this.unlocked) saveField(event.currentTarget);
      });
      html.find("input[data-item-field]").on("keydown",event => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        if (event.currentTarget.dataset.itemField === "array-limit") return saveField(event.currentTarget);
        event.currentTarget.blur();
      });
    }

    async #openAppliedModifier(group,index) {
      if (this.item.type !== "pouvoir" || !Object.hasOwn(MODIFIERS,group)) return;
      const entry = this.item.system[group]?.[index];
      if (!entry) return;
      const cost = entry.data?.cout ?? {};
      const power = this.item;
      const actor = power.actor;
      const canRemove = () => this.unlocked && power.isOwner && (!actor || actor.items.get(power.id) === power) &&
        (!actor?.isToken || !!game.scenes.get(actor.token?.parent?.id)?.tokens.has(actor.token?.id));
      const {OWNER,OBSERVER} = CONST.DOCUMENT_OWNERSHIP_LEVELS;
      const item = new CONFIG.Item.documentClass({
        _id:foundry.utils.randomID(),name:entry.name || MODIFIERS[group],type:"modificateur",
        ownership:{[game.user.id]:this.item.isOwner ? OWNER : OBSERVER},
        system:{type:group === "defauts" ? "defaut" : "extra",description:entry.data?.description ?? "",
          cout:{fixe:cost.fixe ?? true,rang:cost.rang ?? false,value:Math.abs(cost.value ?? 0)}}
      });
      // This preview has an ID for its window, but no entry in the world Items collection.
      return new sheets.modificateur(item,{editable:false,submitOnClose:false,appliedModifier:{
        power,group,index,sourceUuid:entry.sourceUuid,canRemove,version:JSON.stringify(entry)
      }}).render(true);
    }

    async #manageAppliedModifier(command) {
      const {power,group,index,sourceUuid,canRemove,version} = this.#appliedModifier;
      if (command === "open-modifier-source") {
        const source = sourceUuid && await fromUuid(sourceUuid).catch(() => undefined);
        if (source?.type === "modificateur" && source.testUserPermission(game.user,"LIMITED")) {
          return source.sheet?.render(true);
        }
        return ui.notifications.warn("The source Modifier is unavailable.");
      }
      if (await removeAppliedModifier(power,group,index,canRemove,version)) return this.close();
    }

    async #command(control,root) {
      const item = this.item;
      const {itemCommand,group,index,effectId} = control.dataset;
      switch (itemCommand) {
        case "show-misc":
          this.#showMisc = !this.#showMisc;
          return this.render(false);
        case "equipment-grant":
          if (item.type === "talent") return item.update({"system.equipement":!item.system.equipement});
          return;
        case "apply-array-limit": {
          const input = root.querySelector('[data-item-field="array-limit"]');
          if (input) return this.#change(input);
          return;
        }
        case "apply-preset": {
          const query = root.querySelector("[data-base-effect]").value;
          const structure = Object.hasOwn(STRUCTURE_PRESETS,query) ? STRUCTURE_PRESETS[query] : undefined;
          if (structure && inPowerSet(item)) return;
          if (structure === "linked") return item.setFlag(ID,"linkedPower",true);
          if (structure) return this.#setArrayType(structure);
          const effect = POWER_EFFECTS.find(candidate => candidate.name === query);
          if (!effect) throw new Error("Choose a base effect from the list.");
          const patch = {
            ["flags."+ID+".baseEffect"]:effect.name,"system.effetsprincipaux":effect.name,
            "system.type":effect.type,"system.action":effect.action,"system.portee":effect.range,"system.duree":effect.duration
          };
          if (!item.system.effets?.trim()) patch["system.effets"] = "<p>"+foundry.utils.escapeHTML(effect.summary)+"</p>";
          if (effect.cost !== null) patch["system.cout.parrang"] = effect.cost;
          if (effect.duration === "permanent") patch["system.activate"] = true;
          await item.update(patch);
          if (effect.cost === null) ui.notifications.info("Set Base PP per Rank for this effect’s chosen options.");
          return;
        }
        case "add-descriptor":
          return item.update({["system.descripteurs."+nextIndex(item.system.descripteurs)]:""});
        case "remove-descriptor":
          return item.update({["system.descripteurs.-="+index]:null});
        case "add-modifier":
          if (Object.hasOwn(MODIFIERS,group)) return item.update(newModifier(item,group));
          return;
        case "remove-modifier":
          return removeAppliedModifier(item,group,index,() => this.rendered && this.unlocked && item.isOwner &&
            (!item.actor?.isToken || !!game.scenes.get(item.actor.token?.parent?.id)?.tokens.has(item.actor.token?.id)));
        case "remove-profile": {
          if (item.type !== "equipement") return;
          const profiles = item.getFlag(ID,"powerProfiles") ?? [];
          return item.setFlag(ID,"powerProfiles",profiles.filter(entry => entry.uuid !== control.dataset.uuid));
        }
        case "add-effect-row": {
          const effect = effectId ? item.effects.get(effectId)
            : [...item.effects].find(entry => entry.flags?.[SYSTEM]?.variante === "e0");
          const change = {key:"",mode:2,value:"0",priority:null};
          if (effect) {
            await effect.update({changes:[...effect.changes,change]});
            if (item.type !== "pouvoir" || effect.getFlag(SYSTEM,"variante") !== "e0") return;
          } else {
            await item.createEmbeddedDocuments("ActiveEffect", [{
              name:item.name,flags:{[SYSTEM]:{variante:"e0"}},transfer:true,
              disabled:item.type === "pouvoir",changes:[change]
            }]);
            if (item.type !== "pouvoir") return;
          }
          return this.#registerBaseVariant();
        }
        case "register-base-variant":
          return this.#registerBaseVariant();
        case "include-misc-pp":
          return item.setFlag(ID,"useMiscPP",true);
        case "add-variant": {
          const keys = [...item.effects].map(effect => effect.flags?.[SYSTEM]?.variante);
          const index = Math.max(0,...keys.map(key => Number(/^e(\d+)$/.exec(key ?? "")?.[1])).filter(Number.isFinite))+1;
          const variant = "e"+index;
          const name = "Variant "+index;
          await item.createEmbeddedDocuments("ActiveEffect", [{
            name,flags:{[SYSTEM]:{variante:variant}},transfer:true,disabled:true,changes:[]
          }]);
          return item.update({["system.listEffectsVariantes."+variant]:name});
        }
        case "remove-effect-row": {
          const effect = item.effects.get(effectId);
          if (effect) return effect.update({changes:effect.changes.filter((_,i) => i !== Number(index))});
          return;
        }
        case "open-effect":
          return item.effects.get(effectId)?.sheet?.render(true);
      }
    }

    #registerBaseVariant() {
      const item = this.item;
      const variants = item.system.listEffectsVariantes ?? {};
      if (Object.hasOwn(variants,"e0")) return;
      const selected = item.system.effectsVarianteSelected;
      const selectedVariant = selected === "e0" || Object.hasOwn(variants,selected) ? selected : Object.keys(variants)[0] ?? "e0";
      return item.update({"system.listEffectsVariantes.e0":"Base","system.effectsVarianteSelected":selectedVariant});
    }

    #setArrayType(type) {
      const item = this.item;
      if (!Object.hasOwn(ARRAY_TYPES,type)) return;
      if (arrayRole(item) !== "base" || item.system.link) throw new Error("Choose a standalone power to serve as the array base.");
      const members = arrayMembers(item);
      if (type === "none" && members.length) throw new Error("Move or unlink the array members first.");
      if (type === "standard" && members.some(member => arrayRole(member) === "dynamic")) {
        throw new Error("Change or move the Dynamic Effects before making this a Standard array.");
      }
      this.#sections.set("array",true);
      return item.update({["flags."+ID+".arrayType"]:type,
        "system.special":type === "dynamic" && item.actor ? "dynamique" : "standard",
        ...(type === "none" ? {["flags."+ID+".-=arrayLimit"]:null,["flags."+ID+".-=arrayPrimary"]:null} : {})});
    }

    async #change(input) {
      const item = this.item;
      const {itemField,group,index,effectId} = input.dataset;
      const {value,checked} = input;
      if (itemField?.startsWith("array-") && inPowerSet(item)) return;
      if (Object.hasOwn(MODIFIERS,group)) {
        const entry = item.system[group]?.[index];
        if (!entry) return;
        const path = "system."+group+"."+index;
        const cost = entry.data?.cout ?? {value:0};
        const ranked = entry.rankInfo;
        const coverage = rankCoverage(entry);
        if (itemField === "modifier-name") return item.update({[path+".name"]:value.trim()});
        if (itemField === "modifier-basis") {
          if (Object.hasOwn(SCOPED_BASIS,value)) {
            if (coverage?.mode === value) return;
            const rank = coverage?.rank ?? ranked?.rank ?? 1;
            const unitCost = Math.abs(coverage?.unitCost ?? ranked?.unitCost ?? cost.value ?? 0);
            if (!Number.isSafeInteger(rank) || rank < 1 || !Number.isSafeInteger(unitCost)) {
              throw new Error("Use whole numbers for the modifier's cost and ranks.");
            }
            const powerRank = Math.max(1,item.system.cout.rang ?? 0);
            return item.update({
              [path+".rankCoverage"]:{mode:value,first:1,rank:value === "partial" ? Math.min(rank,powerRank) : rank,unitCost},
              [path+".-=rankInfo"]:null
            });
          }
          if (!Object.hasOwn(BASIS,value)) return;
          if (coverage) return item.update({
            [path+".data.cout"]:transferCost({...cost,value:coverage.unitCost},value),
            [path+".-=rankCoverage"]:null
          });
          return item.update({[path+".data.cout"]:transferCost({...cost,value:Math.abs(cost.value)},value)});
        }
        if (coverage) {
          if (itemField === "modifier-cost") coverage.unitCost = Math.abs(number(value,-Infinity,true));
          else if (itemField === "modifier-rank") coverage.rank = number(value,1,true);
          else if (itemField === "modifier-first" && coverage.mode === "partial") coverage.first = number(value,1,true);
          else return;
          if (![coverage.rank,coverage.first,coverage.unitCost].every(Number.isSafeInteger)) {
            throw new Error("Enter a whole number within the supported range.");
          }
          if (itemField !== "modifier-cost" && coverage.mode === "partial" &&
              coverage.rank > (item.system.cout.rang ?? 0)-coverage.first+1) {
            throw new Error("Choose ranks within the power's rank, or use Independent Ranks.");
          }
          return item.update({[path+".rankCoverage"]:coverage});
        }
        if (itemField === "modifier-ranked") {
          if (checked) {
            const magnitude = Math.abs(cost.value);
            return item.update({[path+".data.cout.value"]:magnitude,[path+".rankInfo"]:{rank:1,unitCost:magnitude}});
          }
          return item.update({[path+".-=rankInfo"]:null});
        }
        if (itemField === "modifier-rank" || itemField === "modifier-cost") {
          const rank = itemField === "modifier-rank" ? number(value,1,true) : ranked?.rank ?? 1;
          const unitCost = Math.abs(itemField === "modifier-cost" ? number(value,-Infinity,true) : ranked?.unitCost ?? cost.value);
          const patch = {[path+".data.cout.value"]:rank*unitCost};
          if (ranked) patch[path+".rankInfo"] = {rank,unitCost};
          return item.update(patch);
        }
        return;
      }
      if (effectId) {
        const effect = item.effects.get(effectId);
        if (effect && itemField === "variant-name") {
          const name = value.trim();
          const variant = effect.flags?.[SYSTEM]?.variante;
          if (!name || !variant || variant === "e0") return;
          await effect.update({name});
          return item.update({["system.listEffectsVariantes."+variant]:name});
        }
        const i = Number(index);
        if (!effect?.changes[i]) return;
        const changes = foundry.utils.deepClone(effect.changes);
        const change = changes[i];
        const {trait,mode} = effectPath(change.key);
        if (itemField === "effect-value") change.value = String(number(value));
        else {
          const target = itemField === "effect-trait" ? value : trait;
          const suffix = itemField === "effect-mode" ? value : mode;
          const byRank = suffix === "ranks" || suffix === "surchargeranks";
          change.key = target ? target+"."+suffix+(byRank ? "."+item.id : "") : "";
          change.mode = suffix === "surcharge" || suffix === "surchargeranks" ? 5 : 2;
        }
        return effect.update({changes});
      }
      switch (itemField) {
        case "palette":
        case "theme": {
          const choices = itemField === "palette" ? PALETTES : THEMES;
          if (!value) {
            if (item.getFlag(ID,itemField)) return item.unsetFlag(ID,itemField);
          } else if (Object.hasOwn(choices,value)) return item.setFlag(ID,itemField,value);
          return;
        }
        case "name":
          if (!value.trim()) throw new Error("Enter an item name.");
          return item.update({name:value.trim()});
        case "advantage-rank":
          return item.update({"system.rang":number(value,0,true)});
        case "equipment-cost":
          return item.update({"system.cout":number(value,0)});
        case "type":
          if (!["extra","defaut"].includes(value)) return;
          return item.update({"system.type":value,"system.cout.value":Math.abs(item.system.cout.value)});
        case "cost":
          return item.update({"system.cout.value":Math.abs(number(value,-Infinity,true))});
        case "basis":
          return item.update({"system.cout.fixe":value === "flat","system.cout.rang":value === "rank"});
        case "ranked":
          return item.setFlag(ID,"rankedModifier",checked);
        case "power-rank":
          return item.update({"system.cout.rang":number(value,0,true)});
        case "power-cost":
          return item.update({"system.cout.parrang":number(value,-Infinity,true)});
        case "misc-pp":
          return item.update({"system.cout.divers":number(value.trim() || 0,-Infinity,true),["flags."+ID+".useMiscPP"]:true});
        case "misc-pp-note":
          return item.setFlag(ID,"miscPPNote",value.trim());
        case "linked-power":
          return item.setFlag(ID,"linkedPower",checked);
        case "array-type":
          return this.#setArrayType(value);
        case "array-limit": {
          if (input.disabled || !powerPricing(item).isArrayBase) return;
          const limit = value.trim() === "" ? undefined : Number(value);
          if (input.validity?.badInput || (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))) {
            throw new Error("Enter a positive whole number for the Array Pool, or leave it blank to calculate it.");
          }
          if (limit === item.getFlag(ID,"arrayLimit")) return;
          input.disabled = true;
          try {
            if (limit === undefined) await item.unsetFlag(ID,"arrayLimit");
            else await item.setFlag(ID,"arrayLimit",limit);
            if (input.isConnected) this.render(false);
          } finally {
            input.disabled = false;
          }
          return;
        }
        case "array-primary": {
          const pricing = powerPricing(item);
          if (!pricing.poolOnly) return;
          if (!value) {
            if (item.getFlag(ID,"arrayPrimary")) return item.unsetFlag(ID,"arrayPrimary");
            return;
          }
          if (!pricing.primaryChoices.some(member => member.id === value)) throw new Error("Choose a member of this array.");
          return item.setFlag(ID,"arrayPrimary",value);
        }
        case "array-role": {
          if (!Object.hasOwn(ARRAY_ROLES,value) || arrayRole(item) === value) return;
          if (arrayMembers(item).length) throw new Error("Move or unlink the array members first.");
          const dynamic = value === "dynamic";
          const base = arrayBases(item).find(candidate => candidate.id === item.system.link);
          const keepLink = value !== "base" && base && (!dynamic || base.getFlag(ID,"arrayType") !== "standard");
          this.#sections.set("array",true);
          return item.update({"system.special":dynamic && item.actor ? "dynamique" : value === "alternate" ? "alternatif" : "standard",
            "system.link":keepLink ? base.id : "",["flags."+ID+".arrayRole"]:value,
            ["flags."+ID+".-=arrayType"]:null,["flags."+ID+".-=arrayLimit"]:null,["flags."+ID+".-=arrayPrimary"]:null});
        }
        case "array-base": {
          const role = arrayRole(item);
          if (role === "base") return;
          const base = arrayBases(item).find(candidate => candidate.id === value);
          if (value && (!base || role === "dynamic" && base.getFlag(ID,"arrayType") === "standard")) {
            throw new Error("Choose an available array base for this effect.");
          }
          return item.update({"system.link":value,...(role === "dynamic" && item.actor ? {"system.special":"dynamique"} : {})});
        }
        case "descriptor":
          return item.update({["system.descripteurs."+index]:value.trim()});
        case "effect-label":
          return item.update({"system.effetsprincipaux":value.trim()});
        case "selected-variant":
          if (!Object.hasOwn(item.system.listEffectsVariantes ?? {},value)) {
            if (value !== "e0" || ![...item.effects].some(effect => effect.getFlag(SYSTEM,"variante") === "e0")) return;
            await this.#registerBaseVariant();
          }
          return item.update({"system.effectsVarianteSelected":value});
        default:
          if (Object.hasOwn(fields,itemField)) {
            const patch = {["system."+itemField]:value};
            if (itemField === "duree") patch["system.activate"] = value === "permanent";
            return item.update(patch);
          }
      }
    }
  }

  const sheets = {
    talent:class MM3AdvantageSheet extends MM3ItemSheet {},
    equipement:class MM3EquipmentSheet extends MM3ItemSheet {},
    modificateur:class MM3ModifierSheet extends MM3ItemSheet {},
    pouvoir:class MM3PowerSheet extends MM3ItemSheet {
      static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions,{width:750,height:760});
      }
    }
  };
  for (const [type,sheet] of entries(sheets)) {
    foundry.applications.apps.DocumentSheetConfig.registerSheet(foundry.documents.Item,ID,sheet,{
      types:[type],makeDefault:false,label:"MM3e "+TYPES[type]+" Sheet"
    });
  }
});
