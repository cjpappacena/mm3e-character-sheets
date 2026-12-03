const closingSheets = new WeakSet();

function sheetToken(sheet) {
  const document = sheet.document;
  const actor = sheet.contextActor ?? (document?.documentName === "Actor" ? document : document?.actor);
  return actor?.isToken ? actor.token : null;
}

function closeTokenSheet(sheet) {
  if (closingSheets.has(sheet)) return;
  closingSheets.add(sheet);
  void Promise.resolve().then(() => sheet.close())
    .catch(error => console.error("MM3e Character Sheets | Could not close a deleted token's sheet.",error))
    .finally(() => closingSheets.delete(sheet));
}

export function closeDeletedTokenSheets(token) {
  for (const sheet of Object.values(ui.windows)) {
    if (sheet.options?.classes?.includes("mm3cs") && sheetToken(sheet)?.uuid === token.uuid) {
      closeTokenSheet(sheet);
    }
  }
}

export function guardTokenSheet(sheet, root) {
  const token = sheetToken(sheet);
  if (!token) return;
  const sceneId = token.parent?.id;
  const guard = event => {
    if (game.scenes.get(sceneId)?.tokens.has(token.id)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (closingSheets.has(sheet)) return;
    ui.notifications.warn("This token was removed. Open the sheet from its replacement token or from the Actors directory.");
    closeTokenSheet(sheet);
  };
  for (const type of ["click","dblclick","change","drop","submit"]) root.addEventListener(type,guard,true);
}
