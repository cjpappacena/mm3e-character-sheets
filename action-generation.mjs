import {characterAttackBonus} from "./attack-bonus.mjs";
import {ID} from "./appearance.mjs";
import {powerSetTree} from "./power-sets.mjs";

// Only effects that map directly to the system's native resistance workflow.
const EFFECTS = {damage:"dmg",affliction:"affliction"};
const ATTACK_RANGES = ["contact","distance","perception"];

function validProfile(profile) {
  return profile && Object.hasOwn(EFFECTS,profile.effect) &&
    Number.isInteger(profile.rank) && profile.rank >= 1 && ATTACK_RANGES.includes(profile.range) &&
    typeof profile.uuid === "string" && typeof profile.name === "string";
}

export function powerProfile(power) {
  const system = power.system;
  const name = power.getFlag(ID,"baseEffect") || system.effetsprincipaux;
  const effect = String(name ?? "").trim().match(/^(damage|affliction)(?:\s+\d+)?$/i)?.[1]?.toLowerCase();
  const rank = Number(system.cout?.rang);
  const area = Object.values(system.extras ?? {}).map(extra => extra.name ?? "")
    .find(name => /\b(area|zone)\b/i.test(name)) ?? "";
  const profile = {uuid:power.uuid,name:power.name,effect,rank,range:system.portee,area};
  return validProfile(profile) ? profile : null;
}

export function actionCandidates(actor) {
  const occupied = new Set(Object.values(actor.system.attaque ?? {}).map(attack => attack.links?.pwr).filter(Boolean));
  const gearLinks = actor.getFlag(ID,"equipmentActions") ?? {};
  const gearKeys = new Set(Object.values(actor.system.attaque ?? {}).map(attack => gearLinks[attack._id])
    .filter(Boolean).map(link => link.equipmentId+":"+link.uuid));
  const {parents} = powerSetTree(actor);
  return [...actor.items].flatMap(item => {
    if (item.type === "pouvoir" && !occupied.has(item.id) && parents.get(item.id)?.mode !== "linked") {
      const profile = powerProfile(item);
      return profile ? [{key:item.id,label:item.name,profile,powerId:item.id}] : [];
    }
    if (item.type === "equipement") {
      return (item.getFlag(ID,"powerProfiles") ?? []).filter(validProfile).flatMap(profile => {
        const key = item.id+":"+profile.uuid;
        return gearKeys.has(key) ? [] : [{key,label:item.name+" · "+profile.name,profile,equipmentId:item.id}];
      });
    }
    return [];
  });
}

export function generatedActionPatch(actor, candidates) {
  const patch = {};
  const source = actor.toObject().system.attaque ?? {};
  let index = Math.max(0,...Object.keys(source).map(Number).filter(Number.isFinite));
  for (const {label,profile,powerId,equipmentId} of candidates) {
    const attack = foundry.utils.deepClone(CONFIG.MM3.StdAtk);
    const kind = EFFECTS[profile.effect];
    if (!kind) continue;
    const close = profile.range === "contact";
    const ability = close ? "combativite" : "dexterite";
    const noAttack = !!profile.area || profile.range === "perception";
    Object.assign(attack,{
      _id:foundry.utils.randomID(),label,text:"",isDmg:kind === "dmg",isAffliction:kind === "affliction",
      attaque:noAttack ? 0 : actor.system.caracteristique?.[ability]?.total ?? 0,
      effet:powerId ? 0 : profile.rank
    });
    Object.assign(attack.links,{pwr:powerId ?? "",ability:""});
    Object.assign(attack.settings,{noatk:noAttack,nocrit:noAttack});
    attack.save.passive.type = close ? "parade" : "esquive";
    attack.save[kind].effet = profile.rank;
    attack.area.has = !!profile.area;
    if (actor.type === "personnage" && !noAttack) {
      const type = close ? "combatcontact" : "combatdistance";
      const skills = Object.values(actor.system.competence?.[type]?.list ?? {});
      const matches = skills.filter(skill => skill._id && skill.rang > 0 &&
        skill.label?.trim().toLowerCase() === profile.name.trim().toLowerCase());
      if (matches.length === 1) {
        attack.type = type;
        attack.links.skill = matches[0]._id;
      } else attack.type = "other";
      attack.attaque = characterAttackBonus(actor,attack);
    }
    if (equipmentId) {
      patch["flags."+ID+".equipmentActions."+attack._id] =
        {equipmentId,uuid:profile.uuid,range:profile.range,area:profile.area};
    }
    patch["system.attaque."+(++index)] = attack;
  }
  return patch;
}

export async function generateActions(actor, canEdit) {
  const candidates = actionCandidates(actor);
  if (!candidates.length) {
    ui.notifications.info("No new Damage or Affliction powers or equipment profiles are ready to add.");
    return;
  }
  const escape = foundry.utils.escapeHTML;
  const selected = await foundry.applications.api.DialogV2.prompt({
    window:{title:"Generate Actions"},modal:true,rejectClose:false,
    content:'<p>Choose the Actions to create. Review attack bonuses, resistance and Affliction conditions after creating them.</p>'+
      candidates.map(({key,label,profile}) => '<p><label><input type="checkbox" name="action" value="'+escape(key)+'" checked> '+
        escape(label)+' · '+escape(profile.effect)+' '+profile.rank+'</label></p>').join(""),
    ok:{label:"Create Actions",callback:(_event,button) => new FormData(button.form).getAll("action")}
  });
  if (!selected?.length || !canEdit()) return;
  const current = actionCandidates(actor).filter(candidate => selected.includes(candidate.key));
  if (!current.length) return;
  return actor.update(generatedActionPatch(actor,current));
}
