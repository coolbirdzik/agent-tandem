// Model colors, legend and the period breakdown.
import type { ApiCost } from '../core/api-pricing';
import type { QuotaCycleWindow } from '../core/quota-cycle-ranges';
import type { QuotaTrend } from '../core/quota-estimate';
import { type TokenTotals, usageBreakdown, type UsageProvider } from '../core/usage-dashboard';
import { providerIcon } from '../ui/atoms/provider-icon';
import { createElement as node } from '../ui/foundation/dom';
import { formatCompact as compact, formatNumber as number } from '../ui/foundation/format';
import { el, shared } from './context';
import { costLabel, percent, providerName } from './labels';
import { renderUsage } from './usage';

const periodOverrides = new Map<string, boolean>();
let allPeriodsExpanded: boolean | undefined;
type UsageResult = ReturnType<typeof usageBreakdown>;
type ModelRow = UsageResult['models'][number];
/** Colors follow the model across filters; models beyond the palette share Other. */
const modelSlot = (key: string) => shared.modelSlots.get(key) ?? -1;
const modelColor = (key: string) => modelSlot(key) >= 0 ? `var(--model-${modelSlot(key) + 1})` : 'var(--model-other)';
const slotOrder = (key: string) => modelSlot(key) < 0 ? Number.MAX_SAFE_INTEGER : modelSlot(key);
const bySlot = (a: ModelRow, b: ModelRow) => slotOrder(a.key) - slotOrder(b.key) || b.totals.total - a.totals.total;
export const modelLines = (models: ModelRow[]) => models.map(row => `${row.model} (${providerName(row.provider)}): ${number(row.totals.total)}`).join('\n');
export function modelStack(models: ModelRow[]) {
  const stack = node('div', undefined, 'chart-stack'), total = models.reduce((sum, row) => sum + row.totals.total, 0), segments = new Map<string, number>();
  for (const row of models.slice().sort(bySlot)) segments.set(modelColor(row.key), (segments.get(modelColor(row.key)) ?? 0) + row.totals.total);
  // Flex columns stack top-down; the first stable slot sits on the baseline.
  for (const [color, value] of [...segments].reverse()) { const segment = node('div', undefined, 'chart-segment'); segment.style.background = color; segment.style.height = `${total ? value / total * 100 : 0}%`; stack.append(segment); }
  return stack;
}
function swatch(key: string) { const value = node('i', undefined, 'model-swatch'); value.style.background = modelColor(key); value.setAttribute('aria-hidden', 'true'); return value; }
/** One period has no timeline to draw, so its models become labelled bars instead of a lone column. */
export function modelBars(models: ModelRow[], total: number) {
  const named = models.filter(row => modelSlot(row.key) >= 0), other = models.filter(row => modelSlot(row.key) < 0);
  const rows = named.map(row => ({ key: row.key, icon: providerIcon(row.provider), name: row.model, tokens: row.totals.total, cost: costLabel(row.cost), title: modelLines([row]) }));
  if (other.length) rows.push({ key: '', icon: node('span'), name: `${other.length} other ${other.length === 1 ? 'model' : 'models'}`, tokens: other.reduce((sum, row) => sum + row.totals.total, 0), cost: '', title: modelLines(other) });
  rows.sort((a, b) => b.tokens - a.tokens);
  return rows.map(row => {
    const line = node('div', undefined, 'model-bar'), track = node('div', undefined, 'model-bar-track'), fill = node('span'); line.title = row.title;
    fill.style.width = `${row.tokens / Math.max(1, rows[0]!.tokens) * 100}%`; fill.style.background = modelColor(row.key); track.append(fill);
    const name = node('div', undefined, 'model-label'); name.append(row.icon, node('span', row.name));
    line.append(name, track, node('strong', compact(row.tokens)), node('span', `${total ? Math.round(row.tokens / total * 100) : 0}%`, 'muted'), node('span', row.cost, 'muted')); return line;
  });
}
export function renderModelLegend(models: ModelRow[], total: number) {
  const root = el('chart-legend'); root.replaceChildren();
  const share = (value: number) => total ? `${Math.round(value / total * 100)}%` : '0%';
  for (const row of models.filter(row => modelSlot(row.key) >= 0).sort(bySlot)) {
    const item = node('span'); item.title = `${row.model} · ${providerName(row.provider)} · ${number(row.totals.total)} tokens`;
    item.append(swatch(row.key), node('span', row.model), node('small', share(row.totals.total))); root.append(item);
  }
  const other = models.filter(row => modelSlot(row.key) < 0);
  if (other.length) {
    const item = node('span'); item.title = modelLines(other);
    item.append(swatch(''), node('span', `${other.length} other ${other.length === 1 ? 'model' : 'models'}`), node('small', share(other.reduce((sum, row) => sum + row.totals.total, 0)))); root.append(item);
  }
}
/** Several periods start as one line each; a single period opens straight to its models. */
const periodExpanded = (key: string, count: number) => periodOverrides.get(key) ?? allPeriodsExpanded ?? count === 1;
/** Quota windows the breakdown can convert tokens to, per provider. A provider without an entry has no trustworthy rate. */
export type QuotaRates = Map<UsageProvider, QuotaTrend[]>;
const quotaShare = (value: number) => value > 0 && value < 0.05 ? '<0.1%' : percent(value);
/** One window per table keeps every row to a single value: the cycle's own, otherwise Weekly (5h when no Weekly rate exists). */
const quotaColumn = (rates: QuotaRates, window: QuotaCycleWindow | undefined): QuotaCycleWindow => window ?? ([...rates.values()].some(trends => trends.some(trend => trend.label === 'Weekly')) ? 'Weekly' : '5h');
/** Estimated quota percentage burned by these models, using each provider's observed tokens per 1% (never a measured figure). */
function quotaCell(models: ModelRow[], rates: QuotaRates, label: QuotaCycleWindow) {
  const cell = node('td', undefined, 'numeric quota-share-cell');
  const rate = (row: ModelRow, window: QuotaCycleWindow) => rates.get(row.provider)?.find(trend => trend.label === window);
  const used = models.filter(row => row.totals.total > 0), known = used.filter(row => rate(row, label));
  if (!known.length) {
    cell.textContent = '—'; cell.classList.add('quota-none');
    cell.title = 'No reliable quota rate for this history: it mixes accounts, its account is inferred rather than recorded, or no tokens per 1% has been measured yet.'; return cell;
  }
  const burned = (window: QuotaCycleWindow) => known.reduce((sum, row) => sum + row.totals.total / rate(row, window)!.tokensPerPercent!, 0);
  const partial = known.length < used.length;
  cell.textContent = `${partial ? '≥ ' : ''}${quotaShare(burned(label))}`;
  const lines = (['5h', 'Weekly'] as const).filter(window => known.every(row => rate(row, window))).map(window => `${window}: ${quotaShare(burned(window))}`);
  cell.title = [lines.join(' · '), partial ? 'At least this much: models without a measured rate are not counted.' : '',
    "Estimated from the account's average tokens per 1% of quota, not measured per model: models can burn quota at different rates per token.",
    known.some(row => rate(row, label)!.source !== 'API') ? 'Local estimate · if this account is also used on another device, the percentage reads too high.' : ''].filter(Boolean).join('\n');
  return cell;
}
export function renderPeriods(periods: UsageResult['periods'], rates: QuotaRates, window: QuotaCycleWindow | undefined) {
  const quotaLabel = quotaColumn(rates, window);
  const root = el('period-breakdown'); root.replaceChildren();
  const toggleAll = el('period-toggle-all'), expandAll = !periods.every(period => periodExpanded(period.key, periods.length));
  toggleAll.textContent = expandAll ? 'Expand all' : 'Collapse all'; toggleAll.hidden = periods.length < 2;
  toggleAll.onclick = () => { allPeriodsExpanded = expandAll; periodOverrides.clear(); renderUsage(); };
  if (!periods.length) { root.append(node('p', 'No recorded usage matches these filters.', 'empty')); return; }
  const table = node('table', undefined, 'period-table'), head = node('thead'), heading = node('tr'), body = node('tbody');
  // Codex and Gemini never report cache writes, so the column appears only when it has something to say.
  const cacheWrites = periods.some(period => period.totals.cacheWrite > 0);
  ['Period / model', 'Model mix', 'Total', 'Input', 'Output', 'Cache read', ...(cacheWrites ? ['Cache write'] : []), 'Requests', 'API USD', `${quotaLabel} quota (est.)`].forEach((text, index) => { const cell = node('th', text, index >= 2 ? 'numeric' : ''); cell.scope = 'col'; heading.append(cell); });
  head.append(heading);
  const numbers = (line: HTMLElement, totals: TokenTotals, cost: ApiCost, models: ModelRow[]) => {
    for (const [value, total] of [[totals.total, true], [totals.input], [totals.output], [totals.cacheRead], ...(cacheWrites ? [[totals.cacheWrite]] : []), [totals.requests]] as Array<[number, boolean?]>) {
      const cell = node('td', compact(value), `numeric${total ? ' total-cell' : ''}`); cell.title = number(value); line.append(cell);
    }
    const usd = node('td', costLabel(cost), 'numeric'); usd.title = `${cost.usd.toFixed(6)} USD`;
    line.append(usd, quotaCell(models, rates, quotaLabel));
  };
  for (const [index, period] of periods.entries()) {
    const expanded = periodExpanded(period.key, periods.length), line = node('tr', undefined, 'period-row'), name = node('td', undefined, 'period-name');
    const toggle = node('button', undefined, 'period-toggle'); toggle.setAttribute('aria-expanded', String(expanded));
    const chevron = node('span', undefined, `codicon codicon-chevron-${expanded ? 'down' : 'right'}`); chevron.setAttribute('aria-hidden', 'true');
    toggle.append(chevron, node('span', period.key), node('small', `${period.models.length} ${period.models.length === 1 ? 'model' : 'models'}`, 'muted'));
    line.onclick = () => {
      const restoreFocus = document.activeElement === toggle;
      periodOverrides.set(period.key, !expanded);
      renderUsage();
      if (restoreFocus) root.querySelectorAll<HTMLButtonElement>('.period-toggle')[index]?.focus({ preventScroll: true });
    };
    name.append(toggle); line.append(name);
    const mix = node('td', undefined, 'model-mix-cell'), bar = node('div', undefined, 'model-mix'); bar.title = modelLines(period.models);
    for (const row of period.models.slice().sort(bySlot)) { const segment = node('span'); segment.style.background = modelColor(row.key); segment.style.flexGrow = String(row.totals.total); bar.append(segment); }
    mix.append(bar); line.append(mix); numbers(line, period.totals, period.cost, period.models); body.append(line);
    if (expanded) for (const row of period.models) {
      const detail = node('tr', undefined, 'model-row'), model = node('td', undefined, 'model-name'), share = period.totals.total ? row.totals.total / period.totals.total * 100 : 0;
      const label = node('div', undefined, 'model-label'); label.append(swatch(row.key), providerIcon(row.provider), node('span', row.model)); model.append(label); model.title = `${row.model} · ${providerName(row.provider)}`;
      const shareCell = node('td', undefined, 'model-share-cell'), wrap = node('div', undefined, 'model-share-wrap'), meter = node('div', undefined, 'model-share'), fill = node('span');
      fill.style.width = `${share}%`; fill.style.background = modelColor(row.key); meter.append(fill); wrap.append(meter, node('small', `${Math.round(share)}%`, 'muted')); shareCell.append(wrap);
      detail.append(model, shareCell); numbers(detail, row.totals, row.cost, [row]); body.append(detail);
    }
  }
  table.append(head, body); root.append(table);
}
