// The sheet remains standalone when Automations & Animations is absent or inactive.
export const AUTOMATIONS = "mm3e-automations-animations";

function activeApi() {
  const module = game.modules.get(AUTOMATIONS);
  return module?.active && module.api?.active ? module.api : undefined;
}

export function actionConfiguration() {
  return activeApi()?.actionConfiguration;
}

export function animationEditor() {
  return activeApi()?.visuals?.editAttack;
}

export function resistanceOptions(save) {
  const extension = actionConfiguration();
  if (extension) return extension.resistanceOptions(save);
  return [{label:"Resistances",options:Object.entries(CONFIG.MM3.defenses).map(([key,label]) =>
    ({key,label:game.i18n.localize(label),selected:key === save.type}))}];
}

export function configureResistance(save,selection) {
  const extension = actionConfiguration();
  if (extension) return extension.configureResistance(save,selection);
  if (!Object.hasOwn(CONFIG.MM3.defenses,selection)) throw new Error("Choose an available resistance.");
  // Retain optional metadata while automation is disabled.
  save.type = selection;
}
