export function expandOrOpen(root, selector, open) {
  let pending;
  root.addEventListener("click", event => {
    if (event.target.closest("button")) return;
    const summary = event.target.closest(selector);
    if (!summary || event.detail === 0) return;
    event.preventDefault();
    clearTimeout(pending);
    if (event.detail > 1) return;
    pending = setTimeout(() => {
      if (summary.isConnected) summary.parentElement.open = !summary.parentElement.open;
    },300);
  });
  root.addEventListener("dblclick", event => {
    if (event.target.closest("button")) return;
    const summary = event.target.closest(selector);
    if (!summary) return;
    clearTimeout(pending);
    open(summary);
  });
}
