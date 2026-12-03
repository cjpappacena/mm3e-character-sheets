export function withTextEditorLayout(Base) {
  return class extends Base {
    async activateEditor(name, ...args) {
      const field = this.form?.querySelector(`.mm3cs-rich-text [data-edit="${CSS.escape(name)}"]`);
      const wrapper = field?.closest(".editor");
      const editor = await super.activateEditor(name, ...args);
      const input = wrapper?.querySelector('[contenteditable="true"]');
      if (!input?.isConnected || this.form.classList.contains("mm3cs-modifier-item")) return editor;

      const window = input.ownerDocument.defaultView;
      const scale = this.position.scale || 1;
      const height = Math.min(840, Math.floor((window.innerHeight - 24) / scale));
      if (height > this.position.height) {
        const top = Math.max(0, Math.min(this.position.top, window.innerHeight - height * scale - 12));
        this.setPosition({height, top});
      }
      input.focus({preventScroll:true});
      input.scrollIntoView({block:"nearest",inline:"nearest"});
      return editor;
    }
  };
}

export async function saveActiveEditors(sheet) {
  for (const [name,editor] of Object.entries(sheet.editors)) {
    if (editor.active) await sheet.saveEditor(name,{preventRender:true});
  }
}
