export function stepNumber(input, direction) {
  const before = input.value;
  if (input.disabled || input.readOnly) return false;
  const number = input.valueAsNumber;
  const base = input.dataset.stepBase;
  const min = input.min === "" ? -Infinity : Number(input.min);
  const max = input.max === "" ? Infinity : Number(input.max);
  if (input.step === "any") {
    const start = Number.isFinite(number) ? number : Number(base ?? 0);
    const next = Math.min(max,Math.max(min,Number((start+direction).toPrecision(15))));
    input.valueAsNumber = next;
  } else {
    if (!Number.isFinite(number) && base !== undefined) input.valueAsNumber = Number(base);
    if (direction > 0) input.stepUp();
    else input.stepDown();
  }
  return input.value !== before;
}

export function addNumberSteppers(root) {
  for (const input of root.querySelectorAll('input[type="number"]')) {
    if (input.readOnly || input.parentElement.classList.contains("mm3cs-number-stepper")) continue;
    const document = input.ownerDocument;
    const frame = document.createElement("span");
    frame.className = "mm3cs-number-stepper";
    const buttons = document.createElement("span");
    buttons.className = "mm3cs-step-buttons";
    const label = input.getAttribute("aria-label") || input.labels?.[0]?.textContent.trim() || input.name || "value";
    const step = direction => {
      if (!stepNumber(input,direction)) return;
      input.dispatchEvent(new Event("input",{bubbles:true}));
      input.dispatchEvent(new Event("change",{bubbles:true}));
    };
    for (const [direction,verb,icon] of [[1,"Increase","fa-caret-up"],[-1,"Decrease","fa-caret-down"]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.tabIndex = -1;
      button.setAttribute("aria-label",verb+" "+label);
      button.title = verb+" "+label;
      const arrow = document.createElement("i");
      arrow.className = "fa-solid "+icon;
      arrow.setAttribute("aria-hidden","true");
      button.append(arrow);
      button.addEventListener("mousedown",event => event.preventDefault());
      button.addEventListener("click",() => step(direction));
      buttons.append(button);
    }
    input.before(frame);
    frame.append(input,buttons);
    input.addEventListener("keydown",event => {
      if (event.defaultPrevented || event.isComposing || !["ArrowUp","ArrowDown"].includes(event.key)) return;
      if (input.step !== "any" && (input.value !== "" || input.dataset.stepBase === undefined)) return;
      event.preventDefault();
      step(event.key === "ArrowUp" ? 1 : -1);
    });
  }
}
