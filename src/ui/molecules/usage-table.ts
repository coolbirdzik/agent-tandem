import { createElement } from '../foundation/dom';
import { formatCompact, formatNumber } from '../foundation/format';

export function usageTable(root: HTMLElement, headers: string[], rows: Array<Array<string | number>>, firstNumeric = 1) {
  root.replaceChildren();
  if (!rows.length) { root.append(createElement('p', 'No recorded usage matches these filters.', 'empty')); return; }
  const table = createElement('table'), head = createElement('thead'), heading = createElement('tr'), body = createElement('tbody');
  headers.forEach((text, index) => { const cell = createElement('th', text, index >= firstNumeric ? 'numeric' : ''); cell.scope = 'col'; heading.append(cell); });
  head.append(heading);
  for (const row of rows) {
    const line = createElement('tr');
    row.forEach((value, index) => {
      const cell = createElement('td', typeof value === 'number' ? formatCompact(value) : value, index >= firstNumeric ? 'numeric' : index === 0 ? headers[0] === 'Model' ? 'model-name' : 'period-name' : '');
      if (typeof value === 'number') cell.title = formatNumber(value);
      if (headers[index] === 'API USD') cell.classList.add('numeric');
      if (headers[index] === 'Total') cell.classList.add('total-cell');
      line.append(cell);
    });
    body.append(line);
  }
  table.append(head, body); root.append(table);
}
