import { icon } from '../atoms/icon';
import { createElement } from '../foundation/dom';

export function emptyState(title: string, text: string, name: string, action?: () => void) {
  const node = createElement('div', undefined, 'empty-state');
  node.append(icon(name), createElement('h3', title), createElement('p', text));
  if (action) {
    const browse = createElement('button', 'Browse history', 'secondary');
    browse.onclick = action; node.append(browse);
  }
  return node;
}
