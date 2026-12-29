import { createElement } from '../foundation/dom';

/** A decorative codicon. Name the control that contains it; the glyph is hidden from assistive technology. */
export function icon(name: string, className = ''): HTMLSpanElement {
  const element = createElement('span', undefined, `${className ? `${className} ` : ''}codicon codicon-${name}`);
  element.setAttribute('aria-hidden', 'true');
  return element;
}
