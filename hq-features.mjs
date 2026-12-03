import {ID} from "./appearance.mjs";

// Installation Features in the Mutants & Masterminds 3e Hero's Handbook SRD.
const FEATURES = [
  "Combat Simulator","Communications","Computer","Concealed","Defense System","Dimensional Portal",
  "Dock","Dual Size","Effect","Fire Prevention System","Garage","Grounds","Gym","Habitat","Hangar",
  "Holding Cells","Infirmary","Intelligent","Isolated","Laboratory","Library","Living Space","Movable",
  "Personnel","Power System","Remote Feature","Sealed","Secret","Security System","Self-Repairing",
  "Teleport Lock","Temporal Limbo","Trophy Room","Transport","Variable Environment","Weapons","Workshop"
].map(name => ({name,key:name.toLowerCase().replaceAll(" ","-")}));

export function hqFeatureData(actor) {
  const saved = actor.getFlag(ID,"hqFeatures");
  const selected = new Map((Array.isArray(saved) ? saved : [])
    .filter(entry => Number.isFinite(entry?.cost) && entry.cost >= 1)
    .map(entry => [entry.key,entry.cost]));
  const rows = FEATURES.map(({key,name}) => ({
    key,name,selected:selected.has(key),cost:selected.get(key) ?? 1
  }));
  const checklistCost = rows.reduce((sum,row) => sum + (row.selected ? row.cost : 0),0);
  const otherCost = Math.max(0,(Number(actor.system.cout.particularite) || 0) - checklistCost);
  return {rows,otherCost};
}

export function updateHqFeatures(actor,change) {
  if (actor.type !== "qg") return;
  const {rows,otherCost} = hqFeatureData(actor);
  const {featureToggle,featureCost} = change.dataset;
  const row = rows.find(candidate => candidate.key === (featureToggle ?? featureCost));
  let other = otherCost;
  if (featureToggle && row) row.selected = change.checked;
  else if (featureCost && row?.selected) row.cost = Math.max(1,Math.floor(Number(change.value) || 1));
  else if (Object.hasOwn(change.dataset,"featureOtherCost")) other = Math.max(0,Math.floor(Number(change.value) || 0));
  else return;
  const selected = rows.filter(row => row.selected).map(({key,cost}) => ({key,cost}));
  return actor.update({
    [`flags.${ID}.hqFeatures`]:selected,
    "system.cout.particularite":other + selected.reduce((sum,entry) => sum + entry.cost,0)
  });
}
