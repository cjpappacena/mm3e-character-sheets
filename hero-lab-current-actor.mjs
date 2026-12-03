import {ID} from "./appearance.mjs";
import {linkEquipmentAsset} from "./equipment-assets.mjs";
import {ABILITIES, DEFENSES, MM3, normalize} from "./hero-lab-powers.mjs";
import {applyPowerSetState, currentPowerSets, powerSetTree, serializePowerSetChange, validatePowerSets} from "./power-sets.mjs";

const CATEGORY = {item:"Items", action:"Actions", group:"Power Groupings"};
const ITEM_KIND = {pouvoir:"Power", talent:"Advantage", equipement:"Equipment"};
const BUILD_FIELDS = {
  puissance:"Power level", historique:"Origin", age:"Age", genre:"Gender", yeux:"Eyes", cheveux:"Hair",
  taille:"Height", poids:"Weight"
};
const IMPORT_OPTIONS = {mm3csHeroLabImport:true,render:false};
const entries = value => Object.entries(value ?? {});
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const sameName = (a,b) => normalize(a ?? "") === normalize(b ?? "");
const own = value => value !== null && typeof value === "object" && !Array.isArray(value);
const flagPath = "flags."+ID;
const baseEffect = effect => effect.flags?.[MM3]?.variante === "e0";

function nextIndex(record) {
  return String(1+Math.max(-1,...Object.keys(record).filter(key => /^\d+$/.test(key)).map(Number)));
}

// Foundry merges objects by default. Include deletion keys where a reviewed replacement drops a field.
function difference(patch,path,before,after) {
  if (same(before,after)) return;
  if (after === undefined) {
    const split = path.lastIndexOf(".");
    patch[path.slice(0,split+1)+"-="+path.slice(split+1)] = null;
  } else if (own(before) && own(after)) {
    for (const key of new Set([...Object.keys(before),...Object.keys(after)])) {
      difference(patch,path+"."+key,before[key],after[key]);
    }
  } else patch[path] = after;
}

function rollbackPath(path,snapshot) {
  const parts = path.split(".");
  let parent = snapshot;
  for (const [index,key] of parts.entries()) {
    if (!Object.hasOwn(parent ?? {},key)) return parts.slice(0,index+1).join(".");
    parent = parent[key];
  }
  return path;
}

export function currentActorError(actor) {
  if (!game.user.isGM) return "Only a GM can import into an Actor.";
  if (actor?.isToken) return "This sheet belongs to an unlinked token. Open the intended Actor from the Actors directory to update the world Actor.";
  if (actor?.type !== "personnage" || game.actors.get(actor.id) !== actor || !actor.canUserModify(game.user,"update")) {
    return "The current Actor is unavailable. Open a Character from the Actors directory and start again.";
  }
}

function targetHeading(actor,plan) {
  const escape = foundry.utils.escapeHTML;
  const exported = plan.exported === null ? "" : " · "+plan.exported+" PP in the export";
  return "<p><strong>Target</strong> "+escape(actor.name)+" <small>"+escape(actor.uuid)+"</small></p>"+
    "<p><strong>Source</strong> "+escape(plan.actor.name)+" · "+plan.total+" PP calculated"+exported+".</p>";
}

function matchingName(row,entry) {
  if (sameName(row.label,entry.label)) return true;
  if (row.type !== "pouvoir") return false;
  // The displayed names of Hero Lab powers often include their purchased rank.
  const withoutRank = label => normalize(label).replace(/\s+[+-]?\d+(?:\+\d+)?$/,"");
  return withoutRank(row.label) === withoutRank(entry.label);
}

function candidates(actor,plan,snapshot,id) {
  const createItem = item => ({...item,_id:item._id ?? id()});
  const oldItems = snapshot.items.map(item => ({id:item._id,label:item.name,type:item.type,value:item}));
  const oldActions = entries(snapshot.system.attaque).map(([key,value]) => ({id:value._id,key,label:value.label,value}));
  const groups = currentPowerSets(powerSetTree(actor));
  const oldGroups = [...groups].map(([id,value]) => ({id,label:value.name,value}));
  const before = {item:oldItems,action:oldActions,group:oldGroups};
  return [
    ...plan.items.map(createItem).map(value => ({kind:"item",id:value._id,label:value.name,type:value.type,value})),
    ...Object.values(plan.actor.system.attaque).map(value => ({kind:"action",id:value._id,label:value.label,value})),
    ...entries(plan.sets).map(([id,value]) => ({kind:"group",id,label:value.name,value}))
  ].map(row => ({...row,matches:before[row.kind].filter(entry => entry.type === row.type && matchingName(row,entry))}));
}

function rowLabel(row) {
  return row.kind === "item" ? (ITEM_KIND[row.type] ?? row.type)+" · "+row.label : row.label;
}

function conflictHtml(rows,values) {
  const escape = foundry.utils.escapeHTML;
  return rows.map((row,index) => {
    if (!row.matches.length) return "";
    const options = [
      ["","Choose an option"], ["add","Add a separate entry"],
      ...row.matches.flatMap((match,i) => {
        const name = match.label+(row.matches.length > 1 ? " ("+match.id+")" : "");
        const keep = ["keep-"+i,"Keep and reuse "+name];
        const canReplace = row.kind !== "item" || !row.value.effects?.some(baseEffect) ||
          (match.value.effects ?? []).filter(baseEffect).length <= 1;
        return canReplace ? [keep,["replace-"+i,"Replace imported fields in "+name]] : [keep];
      })
    ];
    return '<p><label>'+escape(CATEGORY[row.kind]+" · "+rowLabel(row))+'<br><select name="conflict-'+index+'" required>'+
      options.map(([value,label]) => '<option value="'+value+'"'+(values?.get("conflict-"+index) === value ? " selected" : "")+
        ">"+escape(label)+"</option>").join("")+"</select></label></p>";
  }).join("");
}

function selectEntries(rows,values) {
  const used = new Set();
  return rows.map((row,index) => {
    if (!row.matches.length || values?.get("conflict-"+index) === "add") return {...row,operation:"add"};
    const choice = /^(keep|replace)-(\d+)$/.exec(values?.get("conflict-"+index) ?? "");
    const match = row.matches[Number(choice?.[2])];
    if (!match) throw new Error("Choose how to handle "+rowLabel(row)+".");
    const key = row.kind+":"+match.id;
    if (used.has(key)) throw new Error("Choose a different destination for "+rowLabel(row)+". Each existing entry can be used once.");
    used.add(key);
    return {...row,operation:choice[1],match};
  });
}

function buildFields(before,plan) {
  const changes = [];
  const old = before.system, next = plan.actor.system;
  const add = (path,label,from,to) => {
    if (!same(from,to)) changes.push({path,label,from,to});
  };
  for (const [key,label] of entries(BUILD_FIELDS)) {
    if (next[key] !== "" && next[key] !== undefined) add("system."+key,label,old[key],next[key]);
  }
  for (const [label,key] of entries(ABILITIES)) {
    for (const field of ["base","absente"]) {
      if (next.caracteristique[key]?.[field] !== undefined) {
        add("system.caracteristique."+key+"."+field,label+(field === "base" ? " purchased rank" : " absence"),
          old.caracteristique[key]?.[field],next.caracteristique[key][field]);
      }
    }
  }
  for (const [label,key] of entries(DEFENSES)) {
    if (next.defense[key]?.base !== undefined) {
      add("system.defense."+key+".base",label+" purchased rank",old.defense[key]?.base,next.defense[key].base);
    }
  }
  for (const [key,skill] of entries(next.competence)) {
    const current = old.competence[key];
    if (skill.rang !== undefined) {
      add("system.competence."+key+".rang",plan.skillNames[key]+" purchased rank",current?.rang,skill.rang);
      continue;
    }
    mergeNamed(current?.list,skill.list,"system.competence."+key+".list","Specialty",add);
  }
  mergeNamed(old.complications,next.complications,"system.complications","Complication",add);
  add("system.initiative.base","Initiative rank",old.initiative.base,next.initiative.base);
  add("system.pp.base","Starting PP",old.pp.base,next.pp.base);
  add("system.pp.gain","Awarded PP",old.pp.gain,next.pp.gain);
  const oldFlags = before.flags[ID] ?? {};
  for (const [key,value] of entries(plan.actor.flags[ID].heroLab)) {
    add(flagPath+".heroLab."+key,key === "languages" ? "Languages" : "Hero Lab exported PP",oldFlags.heroLab?.[key],value);
  }
  for (const [key,label] of [["minion","Minion status"],["characterType","Character type"]]) {
    const value = plan.actor.flags[ID][key];
    if (value !== undefined) add(flagPath+"."+key,label,oldFlags[key],value);
  }
  return changes;
}

function mergeNamed(current,incoming,path,label,add) {
  const available = {...current};
  for (const value of Object.values(incoming ?? {})) {
    const matches = entries(available).filter(([,entry]) => sameName(entry.label,value.label));
    const [index,old] = matches.length === 1 ? matches[0] : [nextIndex(available)];
    const next = old ? {...old,...("rang" in value ? {rang:value.rang} : {description:value.description})} : value;
    available[index] = next;
    add(path+"."+index,label+" · "+value.label,old,next);
  }
}

function sameProfile(a,b) {
  return a.effect === b.effect && sameName(a.name,b.name);
}

function replacementItem(row,id) {
  const old = row.match.value;
  const incoming = row.value;
  const flags = {...old.flags[ID],...incoming.flags?.[ID]};
  if (incoming.flags?.[ID]?.powerProfiles?.length) {
    const profiles = [...(old.flags[ID]?.powerProfiles ?? [])];
    for (const profile of incoming.flags[ID].powerProfiles) {
      const index = profiles.findIndex(prior => sameProfile(prior,profile));
      if (index === -1) profiles.push(profile);
      else profiles[index] = {...profile,uuid:profiles[index].uuid};
    }
    flags.powerProfiles = profiles;
  }
  const system = {...old.system,...incoming.system};
  const effects = [...old.effects];
  if (incoming.type === "pouvoir") {
    system.cout = {...old.system.cout,...incoming.system.cout};
    if (incoming.system.listEffectsVariantes) {
      system.listEffectsVariantes = {...old.system.listEffectsVariantes,...incoming.system.listEffectsVariantes};
      system.effectsVarianteSelected = old.system.effectsVarianteSelected || incoming.system.effectsVarianteSelected;
    }
    const effect = incoming.effects?.find(baseEffect);
    if (effect) {
      const existing = effects.findIndex(baseEffect);
      if (effects.filter(baseEffect).length > 1) throw new Error("Choose Keep or Add for "+row.label+". It has multiple Base Active Effects.");
      const prior = effects[existing];
      const update = {...prior,...effect,_id:prior?._id ?? id(),
        disabled:effect.disabled || system.effectsVarianteSelected !== "e0",
        flags:{...prior?.flags,[MM3]:{...prior?.flags?.[MM3],...effect.flags[MM3]}}};
      if (prior) effects[existing] = update;
      else effects.push(update);
    }
  }
  return {...old,name:incoming.name,system,effects,flags:{...old.flags,[ID]:flags}};
}

function remapGroup(record,ids) {
  const mapped = {...record,members:record.members.map(id => ids.get(id) ?? id)};
  for (const key of ["primary","selected","actionId"]) {
    if (mapped[key]) mapped[key] = ids.get(mapped[key]) ?? mapped[key];
  }
  if (record.ranks) mapped.ranks = Object.fromEntries(entries(record.ranks).map(([id,rank]) => [ids.get(id) ?? id,rank]));
  return mapped;
}

function prepareUpdate(actor,plan,snapshot,rows,values,id) {
  const selected = selectEntries(rows,values);
  const ids = new Map(selected.map(row => [row.id,row.match?.id ?? row.id]));
  const changes = buildFields(snapshot,plan);
  const previous = currentPowerSets(powerSetTree(actor));
  const groups = new Map(previous);
  const groupUpdates = [];
  const sourceGear = plan.actor.flags[ID].equipmentActions ?? {};
  const targetGear = snapshot.flags[ID]?.equipmentActions ?? {};
  const actions = {...snapshot.system.attaque};
  const itemRows = selected.filter(row => row.kind === "item");
  const items = new Map(snapshot.items.map(item => [item._id,item]));
  for (const row of itemRows) {
    if (row.operation === "keep") continue;
    const item = row.operation === "replace" ? replacementItem(row,id) : row.value;
    if (row.operation === "add" && items.has(item._id)) throw new Error("An Item ID already exists. Start the import again.");
    items.set(item._id,item);
  }
  for (const row of selected) {
    if (row.operation === "keep") continue;
    if (row.kind === "group") {
      const groupId = ids.get(row.id);
      const record = remapGroup(row.value,ids);
      groupUpdates.push([groupId,record]);
      groups.set(groupId,record);
    }
    if (row.kind === "action") {
      const attackId = ids.get(row.id);
      const key = row.match?.key ?? nextIndex(actions);
      if (!row.match && Object.values(actions).some(attack => attack._id === attackId)) {
        throw new Error("An Action ID already exists. Start the import again.");
      }
      const links = {...row.value.links};
      if (links.pwr) links.pwr = ids.get(links.pwr) ?? links.pwr;
      const next = {...row.match?.value,...row.value,_id:attackId,links,
        ...(row.match?.value ? {text:row.match.value.text ?? ""} : {})};
      actions[key] = next;
      changes.push({path:"system.attaque."+key,from:row.match?.value,to:next});
      const gear = sourceGear[row.id];
      if (gear) {
        const equipmentId = ids.get(gear.equipmentId);
        const incoming = itemRows.find(item => item.id === gear.equipmentId);
        const source = incoming?.value.flags?.[ID]?.powerProfiles?.find(profile => profile.uuid === gear.uuid);
        const profile = items.get(equipmentId)?.flags?.[ID]?.powerProfiles?.find(profile => source && sameProfile(profile,source));
        if (!profile) throw new Error(row.label+" requires an imported equipment profile. Choose Add or Replace for its Equipment.");
        changes.push({path:flagPath+".equipmentActions."+attackId,from:targetGear[attackId],
          to:{...gear,equipmentId,uuid:profile.uuid}});
      } else if (targetGear[attackId]) {
        changes.push({path:flagPath+".equipmentActions."+attackId,from:targetGear[attackId]});
      }
    }
  }
  const projected = {items:[...items.values()].map(item => ({...item,id:item._id,getFlag:(scope,key) => item.flags?.[scope]?.[key]}))};
  try {
    validatePowerSets(projected,groups);
  } catch (error) {
    throw new Error("Review your Item and Power Grouping choices. An existing power may already belong to a different grouping. "+error.message);
  }
  return {selected,changes,items,groups,groupUpdates};
}

function newDependents(actor,plan) {
  const equipment = new Set(Object.values(actor.getFlag(ID,"equipmentAssets") ?? {}));
  const linked = game.actors.filter(other => equipment.has(other.uuid) || other.getFlag(ID,"heroLabParent") === actor.uuid);
  return plan.children.map(child => {
    const index = linked.findIndex(other => other.type === child.actor.type && sameName(other.name,child.actor.name));
    const existing = index === -1 ? undefined : linked.splice(index,1)[0];
    return {plan:child,existing};
  });
}

function updatePreview(actor,plan,prepared,dependents) {
  const escape = foundry.utils.escapeHTML;
  const list = values => values.length ? "<ul>"+values.map(value => "<li>"+escape(value)+"</li>").join("")+"</ul>" :
    "<p>No changes.</p>";
  const fields = prepared.changes.filter(change => change.label).map(({label,from,to}) => {
    const operation = from === undefined || from === "" ? "Add" : "Replace";
    const values = typeof to === "number" || typeof to === "boolean" ? " · "+(from ?? "—")+" → "+to : "";
    return operation+" · "+label+values;
  });
  const operation = {keep:"Keep and reuse",replace:"Replace imported fields",add:"Add"};
  const rowSummary = row => {
    const destination = row.match ? " · "+row.match.label+" ("+row.match.id+")" : "";
    let members = "";
    if (row.kind === "group" && row.operation !== "keep") {
      const group = prepared.groups.get(row.match?.id ?? row.id);
      members = " · Members "+group.members.map(id => prepared.items.get(id)?.name ?? prepared.groups.get(id)?.name ?? id).join(", ");
    }
    return operation[row.operation]+" · "+rowLabel(row)+destination+members;
  };
  return targetHeading(actor,plan)+"<div class=\"mm3cs-hero-lab-preview\">"+
    "<p>Existing ownership, portrait, token settings, and unrelated Items and Actions are preserved. "+
    "The saved PP total includes any retained build entries.</p>"+
    "<section><h3>Actor fields</h3>"+list(fields)+"</section>"+
    entries(CATEGORY).map(([kind,label]) => "<section><h3>"+label+"</h3>"+list(prepared.selected.filter(row => row.kind === kind)
      .map(rowSummary))+"</section>").join("")+
    (dependents.length ? "<section><h3>Dependents</h3>"+list(dependents.map(({plan,existing}) =>
      (existing ? "Keep existing · "+existing.name+" ("+existing.uuid+")" : "Create and link · "+plan.actor.name)))+"</section>" : "")+
    (plan.warnings.length ? "<details><summary>Import review messages</summary>"+list(plan.warnings)+"</details>" : "")+"</div>";
}

function itemPatch(before,after) {
  const patch = {_id:before._id};
  difference(patch,"name",before.name,after.name);
  difference(patch,"system",before.system,after.system);
  difference(patch,flagPath,before.flags[ID],after.flags[ID]);
  return patch;
}

async function writeItemEffects(item,wanted,removeNew = false) {
  const prior = new Map(item.toObject().effects.map(effect => [effect._id,effect]));
  const updates = [], creates = [];
  for (const effect of wanted) {
    const old = prior.get(effect._id);
    if (old) {
      const patch = {_id:effect._id};
      for (const key of new Set([...Object.keys(old),...Object.keys(effect)])) {
        if (key !== "_stats") difference(patch,key,old[key],effect[key]);
      }
      if (Object.keys(patch).length > 1) updates.push(patch);
      prior.delete(effect._id);
    } else creates.push(effect);
  }
  if (updates.length && (await item.updateEmbeddedDocuments("ActiveEffect",updates,IMPORT_OPTIONS)).length !== updates.length) {
    throw new Error("Foundry could not update the Active Effects for "+item.name+".");
  }
  if (creates.length) {
    const created = await item.createEmbeddedDocuments("ActiveEffect",creates,{...IMPORT_OPTIONS,keepId:true});
    if (created.length !== creates.length || creates.some(effect => !item.effects.has(effect._id))) {
      throw new Error("Foundry could not create the Active Effects for "+item.name+".");
    }
  }
  if (removeNew && prior.size) {
    await item.deleteEmbeddedDocuments("ActiveEffect",[...prior.keys()],IMPORT_OPTIONS);
    if ([...prior.keys()].some(id => item.effects.has(id))) throw new Error("Could not remove new Active Effects.");
  }
}

async function commitUpdate(actor,snapshot,prepared,dependents,createPlan) {
  return serializePowerSetChange(actor,async () => {
    const unavailable = currentActorError(actor);
    if (unavailable) throw new Error(unavailable);
    if (!same(snapshot,actor.toObject())) throw new Error("The target changed while the preview was open. Start the import again to review its current data.");
    if (dependents.some(({existing}) => existing && game.actors.get(existing.id) !== existing)) {
      throw new Error("An existing dependent changed while the preview was open. Start the import again.");
    }
    const previous = powerSetTree(actor);
    const added = prepared.selected.filter(row => row.kind === "item" && row.operation === "add").map(row => row.value);
    const replaced = prepared.selected.filter(row => row.kind === "item" && row.operation === "replace");
    const createdActors = [];
    try {
      if (added.length) {
        const created = await actor.createEmbeddedDocuments("Item",added,{...IMPORT_OPTIONS,keepId:true});
        if (created.length !== added.length || added.some(item => !actor.items.has(item._id))) {
          throw new Error("Foundry could not create all of the Items with their links.");
        }
      }
      const updates = replaced.map(row => itemPatch(row.match.value,prepared.items.get(row.match.id)))
        .filter(patch => Object.keys(patch).length > 1);
      if (updates.length && (await actor.updateEmbeddedDocuments("Item",updates,IMPORT_OPTIONS)).length !== updates.length) {
        throw new Error("Foundry could not update all of the selected Items.");
      }
      for (const row of replaced) {
        await writeItemEffects(actor.items.get(row.match.id),prepared.items.get(row.match.id).effects);
      }
      const next = validatePowerSets(actor,prepared.groups);
      await applyPowerSetState(actor,previous,next,prepared.groupUpdates);
      const patch = {};
      for (const {path,from,to} of prepared.changes) difference(patch,path,from,to);
      for (const [id,record] of prepared.groupUpdates) {
        difference(patch,flagPath+".powerSets."+id,actor.getFlag(ID,"powerSets")?.[id],record);
      }
      if (Object.keys(patch).length && !await actor.update(patch,IMPORT_OPTIONS)) {
        throw new Error("Foundry could not save the updated Actor.");
      }
      for (const child of dependents) {
        if (child.existing) continue;
        const dependent = await createPlan(child.plan,createdActors,[]);
        if (dependent.type === "vehicule" || dependent.type === "qg") {
          await linkEquipmentAsset(actor,dependent.uuid,() => !currentActorError(actor));
        } else await dependent.setFlag(ID,"heroLabParent",actor.uuid);
      }
    } catch (error) {
      let recoveryFailures = 0;
      const recover = async task => { try { await task(); } catch { recoveryFailures++; } };
      await recover(async () => {
        const current = actor.toObject(), patch = {};
        const paths = new Set([...prepared.changes.map(change => change.path),"system.pwr",
          flagPath+".powerSets",flagPath+".equipmentAssets"].map(path => rollbackPath(path,snapshot)));
        const get = (data,path) => path.split(".").reduce((value,key) => value?.[key],data);
        for (const path of paths) difference(patch,path,get(current,path),get(snapshot,path));
        if (Object.keys(patch).length && !await actor.update(patch,IMPORT_OPTIONS)) throw new Error("Could not restore Actor fields.");
      });
      for (const old of snapshot.items) {
        const item = actor.items.get(old._id);
        if (item && same(item.toObject(),old)) continue;
        await recover(async () => {
          if (!item) throw new Error("An existing Item is unavailable.");
          const patch = itemPatch(item.toObject(),old);
          delete patch._id;
          if (Object.keys(patch).length && !await item.update(patch,IMPORT_OPTIONS)) throw new Error("Could not restore an Item.");
          await writeItemEffects(item,old.effects,true);
        });
      }
      const ids = added.filter(item => actor.items.has(item._id)).map(item => item._id);
      if (ids.length) await recover(async () => {
        await actor.deleteEmbeddedDocuments("Item",ids,IMPORT_OPTIONS);
        if (ids.some(id => actor.items.has(id))) throw new Error("Could not remove new Items.");
      });
      for (const dependent of createdActors.reverse()) await recover(async () => {
        await dependent.delete();
        if (game.actors.has(dependent.id)) throw new Error("Could not remove a new dependent.");
      });
      const recovery = recoveryFailures ? " Recovery was incomplete. Reopen the Actor and check related Items and dependents." :
        " The import changes were rolled back.";
      throw new Error(error.message+recovery,{cause:error});
    }
  });
}

export async function openCurrentActorImport(actor,plan,createPlan,refreshSheet) {
  const unavailable = currentActorError(actor);
  if (unavailable) throw new Error(unavailable);
  const snapshot = actor.toObject();
  const id = foundry.utils.randomID;
  const rows = candidates(actor,plan,snapshot,id);
  const dependents = newDependents(actor,plan);
  const {DialogV2} = foundry.applications.api;
  const dialog = {classes:["mm3cs-hero-lab-dialog"],position:{width:620},rejectClose:false,modal:true};
  let choices, prepared, error;
  if (rows.some(row => row.matches.length)) {
    do {
      choices = await DialogV2.wait({...dialog,window:{title:"Review Current Actor Conflicts",resizable:true},
        content:targetHeading(actor,plan)+(error ? "<p>"+foundry.utils.escapeHTML(error.message)+"</p>" : "")+
          "<p>Choose how to handle each matching name.</p>"+conflictHtml(rows,choices),
        buttons:[{action:"review",label:"Review Changes",default:true,callback:(_event,button) => new FormData(button.form)},
          {action:"cancel",label:"Cancel",callback:() => null}]});
      if (typeof choices?.get !== "function") return;
      try {
        prepared = prepareUpdate(actor,plan,snapshot,rows,choices,id);
      } catch (problem) {
        error = problem;
      }
    } while (!prepared);
  } else prepared = prepareUpdate(actor,plan,snapshot,rows,undefined,id);
  const confirmed = await DialogV2.confirm({...dialog,window:{title:"Preview Import to Current Actor",resizable:true},
    content:updatePreview(actor,plan,prepared,dependents),yes:{label:"Update "+actor.name},no:{label:"Cancel"}});
  if (!confirmed) return;
  try {
    await commitUpdate(actor,snapshot,prepared,dependents,createPlan);
  } finally {
    refreshSheet?.();
  }
  ui.notifications.info("Updated "+actor.name+" · "+actor.system.pp.used+" PP.");
}
