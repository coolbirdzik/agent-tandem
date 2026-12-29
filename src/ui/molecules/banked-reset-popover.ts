import { bankedResetDetails } from '../../core/banked-resets';
import { createElement } from '../foundation/dom';

/** Compact "Banked resets" summary; the per-reset expiry lines open in a popover on hover, focus or click. */
export function bankedResetPopover(resets: Parameters<typeof bankedResetDetails>[0]): HTMLElement | undefined {
  const [summary, ...lines] = bankedResetDetails(resets); if (!summary) return undefined;
  const wrap = createElement('div', undefined, 'banked-reset');
  if (!lines.length) { wrap.append(createElement('span', summary, 'muted')); return wrap; }
  const trigger = createElement('button', summary, 'banked-reset-trigger quiet'); trigger.type = 'button'; trigger.setAttribute('aria-haspopup', 'true'); trigger.setAttribute('aria-expanded', 'false');
  const panel = createElement('div', undefined, 'banked-reset-popover'); panel.setAttribute('role', 'tooltip');
  for (const line of lines) panel.append(createElement('p', line));
  let pinned = false, hovered = false;
  const setOpen = (open: boolean) => { wrap.dataset.open = String(open); trigger.setAttribute('aria-expanded', String(open)); };
  wrap.onmouseenter = () => { hovered = true; setOpen(true); };
  wrap.onmouseleave = () => { hovered = false; if (!pinned && !wrap.contains(document.activeElement)) setOpen(false); };
  wrap.addEventListener('focusin', () => setOpen(true));
  wrap.addEventListener('focusout', event => { if (!pinned && !hovered && !wrap.contains(event.relatedTarget as Node | null)) setOpen(false); });
  trigger.onclick = () => { pinned = !pinned; setOpen(pinned); };
  wrap.onkeydown = event => { if (event.key === 'Escape') { pinned = false; trigger.focus(); setOpen(false); event.stopPropagation(); } };
  wrap.append(trigger, panel); return wrap;
}
