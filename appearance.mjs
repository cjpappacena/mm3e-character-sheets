export const ID = "mm3e-character-sheets";
export const PALETTES = {
  teal:"Teal", blue:"Blue", purple:"Purple", crimson:"Crimson", amber:"Amber",
  forest:"Forest Green", slate:"Slate", copper:"Copper"
};
export const THEMES = {dark:"Dark",light:"Light"};

export function actorAppearance(actor) {
  const savedPalette = actor.getFlag(ID,"palette");
  const savedTheme = actor.getFlag(ID,"theme");
  const palette = Object.hasOwn(PALETTES,savedPalette) ? savedPalette : "teal";
  const theme = Object.hasOwn(THEMES,savedTheme) ? savedTheme : "dark";
  const choices = (values,selected) => Object.entries(values).map(([key,name]) => ({key,name,selected:key === selected}));
  return {palette,theme,palettes:choices(PALETTES,palette),themes:choices(THEMES,theme)};
}

export function showActorPortrait(actor) {
  if (!actor.img) return;
  return new foundry.applications.apps.ImagePopout({
    src:actor.img, uuid:actor.uuid, window:{title:actor.name}
  }).render(true);
}
