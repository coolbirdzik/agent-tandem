import { icon } from '../atoms/icon';
import { createElement } from '../foundation/dom';

export function conversationAccordion(className: string, label: string, bodyClass: string, iconName?: string) {
  const group = createElement('details', undefined, `conversation-accordion ${className}`);
  const summary = createElement('summary', undefined, 'conversation-accordion-heading');
  const identity = createElement('span', undefined, 'conversation-accordion-identity');
  if (iconName) identity.append(icon(iconName));
  identity.append(createElement('span', label, 'conversation-accordion-title'));
  const chevron = icon('chevron-down');
  chevron.classList.add('conversation-accordion-chevron');
  summary.append(identity, createElement('span', undefined, 'meta'), chevron);
  group.append(summary, createElement('div', undefined, bodyClass));
  return group;
}
