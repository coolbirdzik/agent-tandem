// Model and reasoning popovers.
import { createElement as create } from '../ui/foundation/dom';
import { chatEffort, chatModel, modelTrigger, reasoningSlider, reasoningTrigger } from './composer-elements';
import { dropdowns, element } from './context';

export function renderReasoningSlider() {
  reasoningSlider.max = String(Math.max(0, chatEffort.options.length - 1));
  reasoningSlider.value = String(Math.max(0, chatEffort.selectedIndex));
  reasoningSlider.disabled = chatEffort.disabled;
  element('reasoning-ticks').parentElement!.style.setProperty('--reasoning-fill', `${chatEffort.options.length > 1 ? Math.max(0, chatEffort.selectedIndex) / (chatEffort.options.length - 1) * 100 : 0}%`);
  const label = chatEffort.selectedOptions[0]?.textContent ?? 'Auto';
  reasoningSlider.setAttribute('aria-valuetext', label);
  reasoningSlider.title = chatEffort.title;
  reasoningTrigger.disabled = chatEffort.disabled;
  reasoningTrigger.title = chatEffort.title;
  reasoningTrigger.setAttribute('aria-label', `Choose reasoning effort: ${label}`);
  const triggerLabel = element('reasoning-trigger-label');
  if (triggerLabel.textContent !== label) triggerLabel.textContent = label;
  const output = element('reasoning-value');
  if (output.textContent !== label) output.replaceChildren(create('span', label, 'reasoning-value-change'));
  const ticks = element('reasoning-ticks');
  if (ticks.childElementCount !== chatEffort.options.length) ticks.replaceChildren(...[...chatEffort.options].map(() => create('span')));
}
export let activeComposerPopover: { trigger: HTMLButtonElement; panel: HTMLElement } | undefined;
export function closeComposerPopover(restoreFocus = false) {
  if (!activeComposerPopover) return;
  const { trigger, panel } = activeComposerPopover;
  activeComposerPopover = undefined;
  dropdowns.closeWithin(panel);
  panel.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  if (restoreFocus) trigger.focus();
}
export function positionComposerPopover() {
  if (!activeComposerPopover) return;
  const { trigger, panel } = activeComposerPopover;
  const anchor = trigger.getBoundingClientRect(), bounds = panel.getBoundingClientRect();
  panel.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - bounds.width - 8))}px`;
  const above = anchor.top - bounds.height - 7;
  panel.style.top = `${Math.max(8, above >= 8 ? above : Math.min(anchor.bottom + 7, window.innerHeight - bounds.height - 8))}px`;
}
function bindComposerPopover(trigger: HTMLButtonElement, id: string, focus: () => void) {
  const panel = element(id);
  trigger.onclick = () => {
    if (trigger.disabled) return;
    const wasOpen = activeComposerPopover?.trigger === trigger;
    closeComposerPopover(wasOpen);
    if (wasOpen) return;
    activeComposerPopover = { trigger, panel };
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    positionComposerPopover();
    focus();
  };
  element(`${id}-close`).onclick = () => closeComposerPopover(true);
}
function dismissComposerPopoverOutside(event: Event) {
  const target = event.target;
  if (!activeComposerPopover || !(target instanceof Node)) return;
  const { trigger, panel } = activeComposerPopover;
  if (!panel.contains(target) && !trigger.contains(target)) closeComposerPopover();
}
export function bindComposerPopovers() {
  reasoningSlider.oninput = () => {
    if (reasoningSlider.disabled) return;
    const option = chatEffort.options[Number(reasoningSlider.value)];
    if (!option || option.disabled) { renderReasoningSlider(); return; }
    chatEffort.value = option.value;
    chatEffort.dispatchEvent(new Event('change'));
  };
  bindComposerPopover(modelTrigger, 'model-popover', () => dropdowns.focus(chatModel));
  bindComposerPopover(reasoningTrigger, 'reasoning-popover', () => reasoningTrigger.focus());
  // The popover sits outside the form, so the next native Tab stop would dismiss it.
  reasoningTrigger.onkeydown = event => {
    if (event.key !== 'Tab' || event.shiftKey || activeComposerPopover?.trigger !== reasoningTrigger) return;
    event.preventDefault();
    reasoningSlider.focus();
  };
  // Place the parent before Dropdowns repositions an open child list.
  window.addEventListener('resize', positionComposerPopover, true);
  window.addEventListener('focusin', dismissComposerPopoverOutside);
  window.addEventListener('click', dismissComposerPopoverOutside);
}
