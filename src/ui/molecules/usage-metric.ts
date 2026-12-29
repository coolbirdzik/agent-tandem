import { createElement } from '../foundation/dom';
import { formatCompact, formatNumber } from '../foundation/format';

/** One cell of a stat strip: label, figure, and a short second line. The exact amount is the figure's tooltip. */
export function usageMetric(label: string, value: string | number, detail = '', title = typeof value === 'number' ? formatNumber(value) : undefined) {
  const item = createElement('div'), strong = createElement('strong', typeof value === 'number' ? formatCompact(value) : value); if (title) strong.title = title;
  item.append(createElement('span', label), strong); if (detail) item.append(createElement('small', detail)); return item;
}
