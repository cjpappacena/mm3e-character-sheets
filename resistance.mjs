// Optional Extensions configuration. Native Action records remain editable standalone.
export function actionConfiguration() {
  const module = game.modules.get("mm3e-extensions");
  return module?.active && module.api?.active ? module.api.actionConfiguration : undefined;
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
  // Retain dormant Extensions metadata until edited with Extensions enabled.
  save.type = selection;
}
