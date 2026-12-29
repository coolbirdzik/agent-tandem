import { createElement } from '../foundation/dom';
import { formatCompact, formatNumber } from '../foundation/format';

export function usageMetric(label: string, value: number, detail: string) {
  const item = createElement('div', undefined, 'usage-total'), strong = createElement('strong', formatCompact(value)); strong.title = formatNumber(value);
  item.append(createElement('span', label), strong, createElement('small', detail)); return item;
}
