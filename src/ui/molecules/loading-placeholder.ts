import { skeleton } from '../atoms/skeleton';
import { createElement } from '../foundation/dom';

export function loadingRows(root: HTMLElement, rows = 4) {
  const list = createElement('div', undefined, 'skeleton-rows'); list.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < rows; i++) { const row = createElement('div', undefined, 'skeleton-row'); row.append(skeleton('line'), skeleton('line'), skeleton('line'), skeleton('line')); list.append(row); }
  root.replaceChildren(list);
}
export function loadingAccount(root: HTMLElement) {
  root.append(skeleton('line'), skeleton('caption'), skeleton('meter'), skeleton('caption'), skeleton('meter'));
}
