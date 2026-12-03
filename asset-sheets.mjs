import {VehiculeActorSheet} from "/systems/mutants-and-masterminds-3e/module/sheets/vehicule-actor-sheet.mjs";
import {QGActorSheet} from "/systems/mutants-and-masterminds-3e/module/sheets/qg-actor-sheet.mjs";
import {editAction} from "./action-editor.mjs";
import {ID,PALETTES,THEMES,actorAppearance,showActorPortrait} from "./appearance.mjs";
import {actionRows,enrichText,maneuverRows,movementPowerRows,movementRows,powerRows,usePower} from "./sheet.mjs";
import {guardTokenSheet} from "./token-sheet-lifecycle.mjs";
import {addNumberSteppers} from "./number-steppers.mjs";
import {saveActiveEditors,withTextEditorLayout} from "./text-editors.mjs";
import {hqFeatureData,updateHqFeatures} from "./hq-features.mjs";

const SYSTEM = "mutants-and-masterminds-3e";
const STAT_LABELS = {force:"Strength",vitesse:"Speed",defense:"Defense",robustesse:"Toughness"};
const COST_LABELS = {taille:"Size",...STAT_LABELS,particularite:"Features",pouvoir:"Powers",divers:"Miscellaneous"};

export async function assetSheetData(actor, editable, unlocked, showMisc = false) {
  const system = actor.system;
  const vehicle = actor.type === "vehicule";
  const sizes = Object.entries(vehicle ? CONFIG.MM3.tailles : CONFIG.MM3.qgtailles)
    .map(([key,label]) => ({key,label:game.i18n.localize(label),selected:key === system.taille}));
  const size = sizes.find(entry => entry.selected);
  const powers = actor.items.filter(item => item.type === "pouvoir");
  const actions = actionRows(actor,powers).map(action => ({
    ...action,bonus:action.bonus === "—" ? "—" : String(action.bonus).replace(/^\+/,"")
  }));
  const speeds = movementRows(actor);
  const automaticSpeed = game.settings.get(SYSTEM,"speedcalculate");
  const movement = speeds.filter(row => vehicle || unlocked || row.custom || Number(row.rank) !== 0 || (!automaticSpeed && Number(row.distance) > 0));
  const movementPowers = vehicle ? movementPowerRows(powers) : [];
  const [features,description] = await Promise.all([
    enrichText(actor,system.particularite),enrichText(actor,system.description)
  ]);
  const costs = Object.entries(COST_LABELS).filter(([key]) => system.cout[key] !== undefined)
    .filter(([key]) => key !== "vitesse" && (key !== "divers" || showMisc || system.cout.divers))
    .map(([key,label]) => ({key,label,value:system.cout[key],editable:key === "divers" && showMisc}));
  const hqFeatures = vehicle ? null : hqFeatureData(actor);
  if (hqFeatures && !unlocked) hqFeatures.rows = hqFeatures.rows.filter(row => row.selected);
  return {
    ...actorAppearance(actor), editable,unlocked,showMisc,vehicle,name:actor.name,label:vehicle ? "Vehicle" : "Headquarters",
    portrait:actor.img,token:(actor.token ?? actor.prototypeToken)?.texture?.src,
    sizes,size:size?.label,toughness:system.robustesse,
    stats:vehicle ? Object.entries(STAT_LABELS).map(([key,label]) => {
      const {base,rang,divers,total} = system.caracteristique[key];
      return {key,label,check:key !== "vitesse",base,rang,divers,total};
    }) : [],
    actions,powers:powerRows(actor,powers,actions),initiative:system.initiative,features,description,
    featuresSource:unlocked && vehicle ? foundry.utils.cleanHTML(system.particularite ?? "") : "",
    descriptionSource:unlocked ? foundry.utils.cleanHTML(system.description ?? "") : "",
    featureCost:system.cout.particularite,hqFeatures,legacySpeedCost:vehicle ? system.cout.vitesse : 0,costs,total:system.cout.total,
    movement,movementPowers,showMovement:movement.length || movementPowers.length || unlocked,automaticSpeed,
    maneuvers:vehicle || actions.length || unlocked ? maneuverRows(actor,[]) : []
  };
}

function sheetClass(Base, templates) {
  return class MM3AssetSheet extends withTextEditorLayout(Base) {
    #unlocked = false;
    #showMisc = false;
    #featuresOpen = false;
    #featureChanges = Promise.resolve();

    get buildUnlocked() {
      return this.isEditable && this.#unlocked;
    }

    static get defaultOptions() {
      return foundry.utils.mergeObject(super.defaultOptions,{
        classes:["sheet","actor","mm3cs"],width:880,height:640,resizable:true,submitOnChange:true,closeOnSubmit:false,
        template:"modules/"+ID+"/templates/asset.hbs",
        scrollY:[...(super.defaultOptions.scrollY ?? []),".mm3cs-hq-feature-list"],
        tabs:[{navSelector:".mm3cs-tabs",contentSelector:".mm3cs-pages",initial:"main"}]
      });
    }

    async getData() {
      if (this.actor.limited && !game.user.isGM) return super.getData();
      await templates;
      const data = await assetSheetData(this.actor,this.isEditable,this.buildUnlocked,this.buildUnlocked && this.#showMisc);
      data.featuresOpen = this.#featuresOpen;
      return data;
    }

    async _onDrop(event) {
      if (this.buildUnlocked) return super._onDrop(event);
    }

    activateListeners(html) {
      super.activateListeners(html);
      const root = html[0];
      guardTokenSheet(this,root);
      if (this.actor.limited && !game.user.isGM) return;
      addNumberSteppers(root);
      const actor = this.actor;
      const checklist = root.querySelector("details.mm3cs-hq-features");
      checklist?.addEventListener("toggle",() => {
        if (checklist.isConnected) this.#featuresOpen = checklist.open;
      });
      html.find("[data-feature-toggle], [data-feature-cost], [data-feature-other-cost]").on("change",event => {
        event.stopPropagation();
        if (!this.buildUnlocked) return;
        const {dataset,checked,value} = event.currentTarget;
        const change = {dataset:{...dataset},checked,value};
        this.#featureChanges = this.#featureChanges.then(() => updateHqFeatures(actor,change))
          .catch(error => {
            ui.notifications.error(error.message);
            this.render(false);
          });
      });
      root.addEventListener("keydown",event => {
        const link = event.target.closest("a[role='button']");
        if (link && ["Enter"," "].includes(event.key)) {
          event.preventDefault();
          if (!event.repeat) link.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true,shiftKey:event.shiftKey,altKey:event.altKey}));
        }
      });
      root.addEventListener("dblclick",event => {
        const summary = event.target.closest("summary[data-item]");
        if (summary) actor.items.get(summary.dataset.item)?.sheet?.render(true);
      });
      root.addEventListener("click",event => {
        const control = event.target.closest("button[data-command]");
        if (!control) return;
        const {command,key,value} = control.dataset;
        if (command === "item") return actor.items.get(control.dataset.item)?.sheet?.render(true);
        if (command === "show-portrait" && !this.buildUnlocked) return showActorPortrait(actor);
        if (!this.isEditable || control.disabled) return;
        const handle = async () => {
          if (command === "use-power") return usePower(control,event);
          if (command === "lock") {
            if (this.buildUnlocked) await saveActiveEditors(this);
            this.#unlocked = !this.#unlocked;
            this.#showMisc = false;
            return this.render(false);
          }
          if (command === "maneuver" || command === "reset-maneuvers") {
            const patches = {};
            const rows = maneuverRows(actor,[]);
            for (const row of rows.filter(row => command === "reset-maneuvers" || row.key === key)) {
              const amount = command === "reset-maneuvers" ? 0 : Number(value);
              if (row.steps.some(step => step.value === amount)) {
                const prefix = "system.strategie."+row.key+".";
                patches[prefix+row.up] = amount;
                patches[prefix+row.down] = -amount;
              }
            }
            if (Object.keys(patches).length) return actor.update(patches);
            return;
          }
          if (!this.buildUnlocked) return;
          switch (command) {
            case "show-misc":
              this.#showMisc = !this.#showMisc;
              return this.render(false);
            case "clear-legacy-speed": {
              if (actor.type !== "vehicule" || !actor.system.cout.vitesse) return;
              const cost = actor.system.cout.vitesse;
              const confirmed = await foundry.applications.api.DialogV2.confirm({
                window:{title:"Clear Legacy Speed Cost"},rejectClose:false,
                content:`<p>Remove the separate ${cost} EP Speed charge? Use the Powers tab to purchase the vehicle’s movement effects.</p>`
              });
              if (confirmed && this.buildUnlocked && actor.system.cout.vitesse === cost) {
                return actor.update({"system.cout.vitesse":0});
              }
              return;
            }
            case "palette":
            case "theme":
              if (Object.hasOwn(command === "palette" ? PALETTES : THEMES,key)) return actor.setFlag(ID,command,key);
              return;
            case "configure-action":
              return editAction(actor,key,actorAppearance(actor),() => this.buildUnlocked);
            case "add-movement": {
              const id = "v"+foundry.utils.randomID();
              if (!actor.system.vitesse?.list) return;
              return actor.update({["system.vitesse.list."+id]:{canDel:true,label:"Movement",rang:0,round:0,kmh:0}});
            }
            case "add-power": {
              const [item] = await actor.createEmbeddedDocuments("Item",[{
                name:game.i18n.localize("ITEM.TypePouvoir"),type:"pouvoir",img:"systems/"+SYSTEM+"/assets/icons/pouvoir.svg"
              }]);
              if (item) {
                await actor.update({["system.pwr."+item.id]:{cout:{rang:0}}});
                return item.sheet?.render(true);
              }
              return;
            }
            case "delete-item": {
              const item = actor.items.get(key);
              if (item?.type !== "pouvoir") return;
              const confirmed = await foundry.applications.api.DialogV2.confirm({
                window:{title:"Delete Power"},rejectClose:false,
                content:"<p>Delete <strong>"+foundry.utils.escapeHTML(item.name)+"</strong>?</p>"
              });
              if (confirmed && this.buildUnlocked && actor.items.get(key) === item) {
                await item.delete();
                if (Object.hasOwn(actor.system.pwr ?? {},key)) await actor.update({["system.pwr.-="+key]:null});
              }
              return;
            }
          }
        };
        control.disabled = true;
        void handle().catch(error => ui.notifications.error(error.message)).finally(() => {
          if (control.isConnected) control.disabled = false;
        });
      });
    }
  };
}

Hooks.once("init",() => {
  if (game.system.id !== SYSTEM) return;
  const templates = foundry.applications.handlebars.loadTemplates({
    "mm3cs-power":"modules/"+ID+"/templates/power.hbs"
  });
  for (const [type,Base,label] of [
    ["vehicule",VehiculeActorSheet,"Vehicle"],["qg",QGActorSheet,"Headquarters"]
  ]) {
    foundry.applications.apps.DocumentSheetConfig.registerSheet(foundry.documents.Actor,ID,sheetClass(Base,templates),{
      types:[type],makeDefault:false,label:"MM3e "+label+" Sheet"
    });
  }
});
