import {ID} from "./appearance.mjs";

const ASSET_TYPES = {vehicule:"Vehicle",qg:"Headquarters"};
const flagPath = "flags."+ID+".equipmentAssets.";
const assetKey = uuid => encodeURIComponent(uuid).replaceAll(".","%2E");

function equipmentUuids(character) {
  return Object.values(character.getFlag(ID,"equipmentAssets") ?? {}).filter(uuid => typeof uuid === "string");
}

export async function resolveEquipmentAsset(uuid) {
  if (typeof uuid !== "string" || !uuid) return;
  const actor = await fromUuid(uuid).catch(() => undefined);
  if (actor?.documentName === "Actor" && !actor.isToken && Object.hasOwn(ASSET_TYPES,actor.type) &&
      actor.testUserPermission(game.user,"OBSERVER")) return actor;
}

export async function equipmentAssetRows(character) {
  return Promise.all(equipmentUuids(character).map(async uuid => {
    const actor = await resolveEquipmentAsset(uuid);
    if (!actor) return {uuid,name:"Unavailable equipment link"};
    return {uuid,name:actor.name,label:ASSET_TYPES[actor.type],available:true,cost:actor.system.cout?.total ?? "—"};
  }));
}

export async function linkEquipmentAsset(character, uuid, canEdit) {
  const actor = await resolveEquipmentAsset(uuid);
  if (!canEdit()) return;
  if (!actor) throw new Error("Drop a Vehicle or Headquarters Actor you can access.");
  if (!equipmentUuids(character).includes(actor.uuid)) await character.update({[flagPath+assetKey(actor.uuid)]:actor.uuid});
}

export async function unlinkEquipmentAsset(character, uuid) {
  if (equipmentUuids(character).includes(uuid)) await character.update({[flagPath+"-="+assetKey(uuid)]:null});
}
