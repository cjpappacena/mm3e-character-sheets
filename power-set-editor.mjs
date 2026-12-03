import {DEVICE_FLAWS,SET_MODES,applyPowerSetState,currentPowerSets,isGroupingAction,powerSetTree,serializePowerSetChange,setArrayState,setIsArray,
  validatePowerSets} from "./power-sets.mjs";
import {addNumberSteppers} from "./number-steppers.mjs";

function settingsOptions(tree, id) {
  const disallowed = new Set([id]);
  for (let parent = tree.parents.get(id); parent; parent = tree.parents.get(parent.id)) disallowed.add(parent.id);
  return [...tree.nodes.values()].filter(node => !disallowed.has(node.id) &&
    (!tree.parents.has(node.id) || tree.parents.get(node.id).id === id));
}

export async function editPowerSet(actor, id, canEdit) {
  const tree = powerSetTree(actor);
  const prior = tree.records.get(id);
  if (id && !prior) throw new Error("This Power Grouping no longer exists.");
  const {DialogV2} = foundry.applications.api;
  const {escapeHTML} = foundry.utils;
  const choices = settingsOptions(tree,id);
  const members = new Set(tree.nodes.get(id)?.children.map(node => node.id));
  const attacks = Object.values(actor.system.attaque ?? {}).filter(isGroupingAction);
  const list = (options,selected) => options.map(([value,label]) => '<option value="'+escapeHTML(value)+'"'+
    (value === selected ? " selected" : "")+'>'+escapeHTML(label)+'</option>').join("");
  const optionChoices = choices.map(node => [node.id,node.name]);
  const attackChoices = attacks.filter(attack => attack.links?.pwr).map(attack => '<option value="'+escapeHTML(attack._id)+
    '" data-member="'+escapeHTML(attack.links.pwr)+'"'+(attack._id === prior?.actionId ? " selected" : "")+'>'+
    escapeHTML(attack.label)+'</option>').join("");
  const content = '<div class="mm3cs-set-editor"><label>Name <input name="setName" type="text" value="'+
    escapeHTML(prior?.name ?? "")+'" autofocus></label>'+
    '<label>Type <select name="mode">'+list(Object.entries(SET_MODES),prior?.mode ?? "bundle")+'</select></label>'+
    '<label>Device Flaw <select name="deviceFlaw">'+list([["","None"],...Object.entries(DEVICE_FLAWS)],prior?.flaw?.type ?? "")+'</select></label>'+
    '<label data-device-rounding>Discount rounding <select name="deviceRounding">'+
    list([["rulebook","Rulebook (round up)"],["heroLab","Hero Lab (round to nearest)"]],prior?.flaw?.rounding ?? "rulebook")+'</select></label>'+
    '<div data-array-fields><label>Default active effect <select name="primary">'+
    list([["","Highest-cost option"],...optionChoices],prior?.primary ?? "")+'</select></label>'+
    '<small>For a standard Array, this effect starts active. The most expensive effect sets the minimum pool.</small>'+
    '<label>PP pool <input type="number" name="limit" min="0" step="1" value="'+(Number(prior?.limit) || 0)+'"></label>'+
    '<small>Use 0 to calculate the pool from the most expensive option.</small></div>'+
    '<label data-linked-fields>Linked Action <select name="actionId"><option value="">Find a matching Action</option>'+
    attackChoices+'</select></label>'+
    '<fieldset><legend>Members</legend><div class="mm3cs-set-members">'+
    (choices.length ? choices.map(node => '<label'+(node.children ? ' data-nested-set' : '')+'><input type="checkbox" name="member" value="'+
      escapeHTML(node.id)+'" '+(members.has(node.id) ? "checked" : "")+'> '+escapeHTML(node.name)+
      (node.children ? ' <small>('+SET_MODES[node.mode]+')</small>' : '')+'</label>').join("") :
      '<p>Add a Power on the character sheet to include it here.</p>')+'</div></fieldset></div>';
  const result = await DialogV2.wait({
    classes:["mm3cs","mm3cs-power-set-editor"],window:{title:id ? "Edit Power Grouping" : "Add Power Grouping",positioned:true,resizable:true},
    position:{width:490},content,modal:false,rejectClose:false,
    render:(_event,dialog) => {
      const form = dialog.element?.querySelector("form");
      if (!form) return;
      addNumberSteppers(form);
      const fields = form.elements;
      const sync = () => {
        const mode = fields.mode.value;
        form.querySelector("[data-device-rounding]").hidden = !fields.deviceFlaw.value;
        const arrayFields = form.querySelector("[data-array-fields]");
        const linkedFields = form.querySelector("[data-linked-fields]");
        arrayFields.hidden = !setIsArray({mode});
        linkedFields.hidden = mode !== "linked";
        for (const row of form.querySelectorAll("[data-nested-set]")) {
          row.hidden = mode === "linked";
          row.querySelector("input").disabled = row.hidden;
        }
        const selected = new Set(new FormData(form).getAll("member"));
        for (const option of fields.primary.options) option.hidden = !!option.value && !selected.has(option.value);
        if (fields.primary.selectedOptions[0]?.hidden) fields.primary.value = "";
        for (const option of fields.actionId.options) option.hidden = !!option.value && !selected.has(option.dataset.member);
        if (fields.actionId.selectedOptions[0]?.hidden) fields.actionId.value = "";
      };
      form.addEventListener("change",sync);
      sync();
    },
    buttons:[
      {action:"save",label:"Save Grouping",default:true,callback:(_event,button) => new FormData(button.form)},
      {action:"cancel",label:"Cancel"}
    ]
  });
  if (!(result instanceof FormData) || !canEdit()) return;
  return serializePowerSetChange(actor,() => savePowerSet(actor,id,prior,result,canEdit));
}

async function savePowerSet(actor,id,prior,result,canEdit) {
  if (!canEdit()) return;
  const current = powerSetTree(actor);
  if (id && JSON.stringify(prior) !== JSON.stringify(current.records.get(id))) {
    throw new Error("This Power Grouping changed while you were editing. Open it again.");
  }
  const name = String(result.get("setName") ?? "").trim();
  const mode = result.get("mode");
  if (!name || !Object.hasOwn(SET_MODES,mode)) throw new Error("Enter a name and type for the Power Grouping.");
  const selected = result.getAll("member");
  const set = {name,mode,members:[...new Set(selected)],flaw:null};
  const flaw = result.get("deviceFlaw");
  if (Object.hasOwn(DEVICE_FLAWS,flaw)) {
    set.flaw = {type:flaw,rounding:result.get("deviceRounding") === "heroLab" ? "heroLab" : "rulebook"};
  }
  if (mode === "linked") set.actionId = result.get("actionId") || "";
  if (setIsArray(set)) {
    set.limit = Number(result.get("limit"));
    if (!Number.isSafeInteger(set.limit) || set.limit < 0) throw new Error("Enter a whole number for the PP pool.");
    const primary = result.get("primary");
    set.primary = selected.includes(primary) ? primary : "";
    if (mode === "array") set.selected = prior?.mode === mode && selected.includes(prior.selected) ? prior.selected : "";
    if (mode === "dynamic") set.ranks = Object.fromEntries(selected.map(member =>
      [member,prior?.mode === mode ? prior.ranks?.[member] ?? 0 : 0]));
  }
  const records = currentPowerSets(current);
  id ||= "set-"+foundry.utils.randomID();
  records.set(id,set);
  const next = validatePowerSets(actor,records);
  await applyPowerSetState(actor,current,next,[[id,set]]);
}

export async function removePowerSet(actor, id, canEdit) {
  const {DialogV2} = foundry.applications.api;
  const set = powerSetTree(actor).nodes.get(id);
  if (!set?.children) return;
  const confirmed = await DialogV2.confirm({
    window:{title:"Remove Power Grouping"},content:"<p>Remove this grouping and keep its members?</p>",
    yes:{label:"Ungroup"},no:{label:"Cancel"},rejectClose:false
  });
  if (confirmed !== true || !canEdit()) return;
  return serializePowerSetChange(actor,() => ungroupPowerSet(actor,id,canEdit));
}

async function ungroupPowerSet(actor,id,canEdit) {
  if (!canEdit()) return;
  const previous = powerSetTree(actor);
  if (!previous.records.has(id)) return;
  const records = currentPowerSets(previous);
  const changes = [[id,null]];
  const parentId = previous.parents.get(id)?.id;
  if (parentId) {
    const parent = records.get(parentId);
    parent.members = parent.members.filter(member => member !== id);
    changes.push([parentId,parent]);
  }
  records.delete(id);
  await applyPowerSetState(actor,previous,powerSetTree(actor,records),changes);
}

export async function changePowerSetOption(actor, id, optionId, canEdit) {
  const snapshot = powerSetTree(actor);
  const option = snapshot.nodes.get(id)?.children?.find(child => child.id === optionId);
  if (!option?.validOption) return;
  let rank;
  if (option.array.mode === "dynamic") {
    const {DialogV2} = foundry.applications.api;
    const maximum = option.maxRank || 1;
    const current = option.allocation;
    rank = await DialogV2.prompt({
      classes:["mm3cs"],window:{title:"Allocate Dynamic Power",positioned:true,resizable:true},modal:false,rejectClose:false,
      render:(_event,dialog) => {
        if (dialog.element) addNumberSteppers(dialog.element);
      },
      content:option.maxRank ? '<label>Active rank <input name="rank" type="number" min="0" max="'+maximum+
        '" step="1" value="'+current+'" autofocus></label><p>Enter 0 to turn off this option.</p>' :
        '<label><input name="rank" type="checkbox" '+(current ? 'checked' : '')+'> Use this option at full cost</label>',
      ok:{label:"Apply",callback:(_event,button) => {
        const input = button.form.elements.rank;
        return option.maxRank ? input.valueAsNumber : Number(input.checked);
      }}
    });
    if (rank == null) return;
  }
  return serializePowerSetChange(actor,async () => {
    if (!canEdit()) return;
    const previous = powerSetTree(actor);
    const set = setArrayState(previous,id,optionId,rank);
    const records = currentPowerSets(previous);
    records.set(id,set);
    await applyPowerSetState(actor,previous,powerSetTree(actor,records),[[id,set]]);
  });
}

export function movePowerSetMember(actor, id, memberId, canEdit) {
  return serializePowerSetChange(actor,async () => {
    if (!canEdit()) return;
    const previous = powerSetTree(actor);
    const records = currentPowerSets(previous);
    const set = records.get(id);
    const member = previous.nodes.get(memberId);
    const parentId = previous.parents.get(memberId)?.id;
    if (!set || !member || parentId === id) return;
    const changes = [[id,set]];
    if (parentId) {
      const parent = records.get(parentId);
      parent.members = parent.members.filter(key => key !== memberId);
      if (parent.ranks) parent.ranks = Object.fromEntries(Object.entries(parent.ranks).filter(([key]) => key !== memberId));
      changes.push([parentId,parent]);
    }
    set.members.push(memberId);
    const next = validatePowerSets(actor,records);
    await applyPowerSetState(actor,previous,next,changes);
  });
}
