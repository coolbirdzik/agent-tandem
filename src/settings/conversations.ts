// Usage by conversation and its detail dialog.
import { usageBreakdown, type UsageFilters } from '../core/usage-dashboard';
import { quotaWindowLabel } from '../ui/atoms/quota-window-label';
import { createElement as node } from '../ui/foundation/dom';
import { formatCompact as compact, formatNumber as number } from '../ui/foundation/format';
import { conversationRowContent } from '../ui/molecules/conversation-row';
import { usageMetric } from '../ui/molecules/usage-metric';
import { usageTable } from '../ui/molecules/usage-table';
import { openAttribution } from './attribution';
import { el, shared } from './context';
import { usageConversations, usageFilters } from './filters';
import { costLabel } from './labels';
import { usableQuotaTrends } from './quota';

let conversationLimit = 20;
let selectedUsageConversation: string | undefined;
export function closeConversationDetails() {
  selectedUsageConversation = undefined;
  const dialog = el<HTMLDialogElement>('conversation-detail');
  if (!dialog.open) return;
  if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open');
  const button = el('conversation-breakdown').querySelector<HTMLButtonElement>('.conversation-link[aria-expanded="true"]');
  button?.setAttribute('aria-expanded', 'false');
  (button ?? el('conversation-search')).focus({ preventScroll: true });
}
export function renderConversations(filters: UsageFilters) {
  const root = el('conversation-breakdown'), query = el<HTMLInputElement>('conversation-search').value.trim().toLowerCase();
  const rows = usageConversations().map(conversation => ({ conversation, result: usageBreakdown(conversation.days, filters), title: shared.state?.conversationTitles?.[conversation.key] || `${conversation.provider} · ${conversation.id === 'unknown' ? 'Unknown conversation' : conversation.id.slice(0, 8)}` }))
    .filter(row => row.result.totals.total > 0 && (!query || `${row.title} ${row.conversation.id} ${row.conversation.project || ''}`.toLowerCase().includes(query)))
    .sort((a, b) => b.result.totals.total - a.result.totals.total);
  usageTable(root, ['Conversation', 'Tokens', 'Requests', 'API USD', 'Last activity'], rows.slice(0, conversationLimit).map(row => [row.title, row.result.totals.total, row.result.totals.requests, costLabel(row.result.cost), new Date(row.conversation.lastAt).toLocaleDateString()]));
  root.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach((line, index) => {
    const { conversation, title } = rows[index]!;
    const button = node('button', undefined, 'conversation-link');
    button.append(...conversationRowContent(conversation.provider, title, conversation.project));
    button.setAttribute('aria-expanded', String(selectedUsageConversation === conversation.key));
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', 'conversation-detail');
    line.cells[0]!.replaceChildren(button);
    line.onclick = () => {
      selectedUsageConversation = conversation.key;
      renderConversations(filters);
      const dialog = el<HTMLDialogElement>('conversation-detail');
      if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
      el('conversation-title').focus({ preventScroll: true });
    };
  });
  if (rows.length > conversationLimit) { const more = node('button', `Show ${Math.min(20, rows.length - conversationLimit)} more conversations`, 'quiet'); more.onclick = () => { conversationLimit += 20; renderConversations(filters); }; root.append(more); }
  const selected = rows.find(row => row.conversation.key === selectedUsageConversation);
  if (!selected) { closeConversationDetails(); return; }
  const { conversation, result } = selected, t = result.totals;
  el('conversation-title').textContent = selected.title;
  el('conversation-meta').textContent = `${conversation.project || conversation.id} · ${new Date(conversation.firstAt).toLocaleString()} → ${new Date(conversation.lastAt).toLocaleString()}`;
  if (conversation.transcriptDeleted) el('conversation-meta').append(node('span', ' · Transcript deleted, tokens kept'));
  const assign = el<HTMLButtonElement>('conversation-assign');
  assign.disabled = conversation.id === 'unknown' || !!shared.state?.attributionBusy;
  assign.hidden = conversation.provider === 'Antigravity';
  assign.onclick = () => { if (conversation.provider !== 'Antigravity') openAttribution(conversation.provider, conversation.id); };
  el('conversation-totals').replaceChildren(usageMetric('Tokens', t.total, `${number(t.requests)} requests`), usageMetric('Input', t.input, `${compact(t.cacheRead)} cache read`), usageMetric('Output', t.output, `${compact(t.reasoning)} reasoning`), usageMetric('API cost', result.cost.usd, 'Estimate'));
  const costValue = el('conversation-totals').lastElementChild?.querySelector('strong'); if (costValue) { costValue.textContent = costLabel(result.cost); costValue.title = `${result.cost.usd.toFixed(6)} USD`; }
  const quotaRoot = el('conversation-quota'); quotaRoot.replaceChildren();
  const elapsed = conversation.lastAt - conversation.firstAt;
  const lifetime = usageBreakdown(conversation.days, { grouping: 'day' }).totals.total;
  if (elapsed >= 60000) { const pace = node('span', `≈ ${compact(lifetime / elapsed * 60000)} tokens / min`, 'muted'); pace.title = 'Lifetime average across the full recorded conversation span, including idle time.'; quotaRoot.append(pace); }
  for (const trend of usableQuotaTrends(conversation.provider, conversation.days, filters)) {
    const estimate = quotaWindowLabel(`≈ ${number(Math.round(t.total / trend.tokensPerPercent! * 10) / 10)}% ${trend.label} equivalent`, 'span', 'muted');
    estimate.title = `${trend.source} estimate from tokens per 1%. This is not measured per-conversation quota consumption.${trend.source === 'API' ? '' : ' If this account is also used on another device, this percentage reads too high.'}`;
    if (trend.source !== 'API') estimate.append(node('span', ' · this device only', 'quota-local-flag'));
    quotaRoot.append(estimate);
  }
  usageTable(el('conversation-models'), ['Model', 'Input', 'Output', 'Cache read', 'Tokens', 'API USD'], result.models.map(row => [row.model, row.totals.input, row.totals.output, row.totals.cacheRead, row.totals.total, costLabel(row.cost)]));
  usageTable(el('conversation-days'), ['Period', 'Tokens', 'Requests', 'API USD'], result.periods.map(row => [row.key, row.totals.total, row.totals.requests, costLabel(row.cost)]));
}

/** Attach this section's controls. The page calls it once at startup. */
export function bindConversations() {
  el('conversation-close').onclick = closeConversationDetails;
  el('conversation-detail').addEventListener('cancel', event => { event.preventDefault(); closeConversationDetails(); });
  el('conversation-search').oninput = () => { conversationLimit = 20; renderConversations(usageFilters()); };
}
