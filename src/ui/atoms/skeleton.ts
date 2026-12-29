import { createElement } from '../foundation/dom';

/** One decorative loading placeholder. Announce loading separately in a status region. */
export function skeleton(kind = 'line'): HTMLSpanElement {
  const item = createElement('span', undefined, `skeleton skeleton-${kind}`);
  item.setAttribute('aria-hidden', 'true');
  return item;
}
