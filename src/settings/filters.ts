// Date range, quota cycle, provider, account and model filters.
import { type QuotaCycleRange, quotaCycleRanges, type QuotaCycleWindow } from '../core/quota-cycle-ranges';
import { compactCountdown, PROVIDER_GLYPHS, resetClock } from '../core/quota-status';
import { UNKNOWN_ACCOUNT, usageAccount } from '../core/usage-account';
import { localDay, periodKey, type UsageFilters, type UsageGrouping, type UsageProvider } from '../core/usage-dashboard';
import type { ConversationProvider } from '../providers/conversations';
import { quotaWindowLabel } from '../ui/atoms/quota-window-label';
import { createElement as node } from '../ui/foundation/dom';
import { datePickers, el, send, shared } from './context';
import { percent, providerLabel } from './labels';
import { renderAccounts, renderQuotaEstimates, renderQuotaPace } from './quota';
import { renderUsage } from './usage';

export interface AccountChoice { provider?: UsageProvider; title: string; info: string; sortLabel: string }
const RANGE_CHIPS = [['today', 'Today'], ['week', 'Week'], ['month', 'Month'], ['all', 'All']] as const;
const SECONDARY_RANGES = new Set(['yesterday', 'year', 'custom', 'cycle-5h', 'cycle-weekly']);
export function renderRangeChips() {
  const root = el('range-chips'), value = el<HTMLSelectElement>('filter-range').value;
  if (!root.children.length) for (const [key, label] of RANGE_CHIPS) {
    const chip = node('button', label, 'range-chip'); chip.type = 'button'; chip.dataset.range = key;
    chip.onclick = () => { const select = el<HTMLSelectElement>('filter-range'); if (select.value !== key) { select.value = key; select.dispatchEvent(new Event('change')); } };
    root.append(chip);
  }
  root.querySelectorAll<HTMLButtonElement>('[data-range]').forEach(chip => chip.setAttribute('aria-pressed', String(chip.dataset.range === value)));
  const more = el<HTMLSelectElement>('range-more');
  more.value = SECONDARY_RANGES.has(value) ? value : '';
  more.closest('.tandem-dropdown')?.setAttribute('data-active', String(SECONDARY_RANGES.has(value)));
  const isDefault = value === 'today' && !el<HTMLSelectElement>('filter-provider').value && !el<HTMLSelectElement>('filter-account').value && !el<HTMLSelectElement>('filter-model').value && !el<HTMLInputElement>('filter-from').value && !el<HTMLInputElement>('filter-to').value;
  el('reset-filters').hidden = isDefault;
}
let cycleIndex = 0;
let requestedWindow: { from: number; to: number } | undefined;
/** Reset times jitter between polls; within this tolerance a cycle is the same window. */
const sameWindow = (a: { from: number; to: number }, b: { from: number; to: number }) => Math.abs(a.from - b.from) <= 120000 && Math.abs(a.to - b.to) <= 120000;
export function cycleWindow(): QuotaCycleWindow | undefined {
  const value = el<HTMLSelectElement>('filter-range').value;
  return value === 'cycle-5h' ? '5h' : value === 'cycle-weekly' ? 'Weekly' : undefined;
}
export const accountProvider = (id: string): ConversationProvider | undefined => {
  try { const provider = JSON.parse(id)[0]; return provider === 'Codex' || provider === 'Claude' ? provider : undefined; } catch { return undefined; }
};
/** A cycle belongs to one account: the chosen one, otherwise the active sign-in of the chosen or active provider. */
export function cycleAccount(): { provider: ConversationProvider; id: string } | undefined {
  const id = el<HTMLSelectElement>('filter-account').value, chosen = id && id !== UNKNOWN_ACCOUNT ? accountProvider(id) : undefined;
  if (chosen) return { provider: chosen, id };
  const provider = (el<HTMLSelectElement>('filter-provider').value || shared.state?.activeProvider || 'Codex') as ConversationProvider;
  const account = usageAccount(provider, shared.state?.accounts?.[provider]?.account);
  return account ? { provider, id: account.id } : undefined;
}
export function selectedCycle(): { cycles: QuotaCycleRange[]; cycle?: QuotaCycleRange; account?: { provider: ConversationProvider; id: string } } {
  const window = cycleWindow(), account = window ? cycleAccount() : undefined;
  if (!window || !account) return { cycles: [], account };
  const cycles = quotaCycleRanges(account.provider, account.id, window, shared.state?.quotaTicks ?? [], shared.state?.quotaHistory ?? []);
  cycleIndex = Math.max(0, Math.min(cycleIndex, cycles.length - 1));
  return { cycles, cycle: cycles[cycleIndex], account };
}
/** The host aggregates one window at a time, so per-response timestamps never reach the webview. */
export function requestCycleUsage(cycle: QuotaCycleRange | undefined) {
  if (!cycle) { if (requestedWindow) { requestedWindow = undefined; send('usageWindow', null); } return; }
  if (requestedWindow && sameWindow(requestedWindow, cycle)) return;
  requestedWindow = { from: cycle.from, to: cycle.to }; send('usageWindow', requestedWindow);
}
export function cycleUsage() {
  const { cycle } = selectedCycle(), window = shared.state?.usageWindow;
  return cycle && window && sameWindow(window, cycle) ? window : undefined;
}
export const usageDays = () => cycleWindow() ? cycleUsage()?.days ?? [] : shared.state?.data?.days ?? [];
export const usageConversations = () => cycleWindow() ? cycleUsage()?.conversations ?? [] : shared.state?.data?.conversations ?? [];
export function renderCycleBar() {
  const window = cycleWindow(); el('cycle-bar').hidden = !window;
  if (!window) return;
  const { cycles, cycle, account } = selectedCycle(), title = el('cycle-title'), meta = el('cycle-meta');
  el<HTMLButtonElement>('cycle-prev').disabled = cycleIndex >= cycles.length - 1;
  el<HTMLButtonElement>('cycle-next').disabled = cycleIndex <= 0;
  el<HTMLButtonElement>('cycle-current').disabled = cycleIndex === 0;
  if (!account) { title.replaceChildren(quotaWindowLabel(`No account for ${window} cycles`)); meta.textContent = 'Sign in, or choose an account, to follow its quota cycles.'; return; }
  if (!cycle) { title.replaceChildren(quotaWindowLabel(`No ${window} cycles recorded yet`)); meta.textContent = "AgentTandem records a cycle when it reads this account's quota. Refresh quota while you use the account."; return; }
  const now = Date.now();
  title.textContent = `${resetClock(cycle.from, now)} → ${resetClock(cycle.current ? cycle.resetsAt : cycle.to, now)}`;
  meta.textContent = [cycle.current ? `Current · resets in ${compactCountdown(cycle.resetsAt, now)}` : `${cycleIndex + 1} of ${cycles.length} recorded`,
    cycle.to < cycle.resetsAt ? 'reset early' : '', cycle.usedPercent === undefined ? '' : `${percent(cycle.usedPercent)} used`,
    cycle.estimated ? 'estimated from saved quota history' : ''].filter(Boolean).join(' · ');
  meta.title = cycle.estimated ? 'No quota samples cover this cycle. Its start and any early reset are inferred from saved reset times.' : '';
}
function filtersChanged() { shared.periodLimit = 60; renderUsage(); renderAccounts(); renderQuotaEstimates(); renderQuotaPace(); }
/** The account picker and account cards share one path: an account, every account of one provider, or everything. */
export function selectScope(accountId: string, provider: UsageProvider | '' = '') {
  const accountSelect = el<HTMLSelectElement>('filter-account'), providerSelect = el<HTMLSelectElement>('filter-provider');
  if (accountSelect.value === accountId && providerSelect.value === provider) return;
  accountSelect.value = accountId; providerSelect.value = provider; cycleIndex = 0;
  // A cycle belongs to one account, so all accounts return to a calendar range.
  if (!accountId && !provider && cycleWindow()) el<HTMLSelectElement>('filter-range').value = 'today';
  filtersChanged();
}
/** One picker scopes the whole dashboard: everything, every account of one provider, or one account. */
const PROVIDER_SCOPE = 'provider:';
const UNKNOWN_SCOPE = 'unknown:';
export function renderScopeOptions(choices: Array<[string, AccountChoice]>, providers: ReadonlySet<UsageProvider>, unknownProviders: ReadonlySet<UsageProvider>) {
  const nodes: Array<HTMLOptionElement | HTMLOptGroupElement> = [accountOption('')];
  for (const provider of ['Codex', 'Claude', 'Antigravity'] as const) {
    // A provider with only unattributed history still gets its option, which replaces the old Provider filter.
    const accounts = choices.filter(([, choice]) => choice.provider === provider);
    if (!accounts.length && !providers.has(provider)) continue;
    const group = document.createElement('optgroup');
    group.label = providerLabel(provider);
    const all = new Option(`All ${providerLabel(provider)}`, `${PROVIDER_SCOPE}${provider}`);
    all.title = `Every ${providerLabel(provider)} account`; all.dataset.icon = provider.toLowerCase();
    if (provider === 'Antigravity') all.dataset.glyph = String.fromCodePoint(PROVIDER_GLYPHS.gemini);
    else all.dataset.iconSrc = document.body.dataset[`${all.dataset.icon}Icon`] ?? '';
    group.append(all, ...accounts.map(([id, choice]) => accountOption(id, choice)));
    // Account cards split unknown history by provider, so the picker can name the same slice.
    if (unknownProviders.has(provider)) {
      const unknown = accountOption(UNKNOWN_ACCOUNT, { title: `Unknown ${providerLabel(provider)} account`, info: 'Unattributed history', sortLabel: '' });
      unknown.value = `${UNKNOWN_SCOPE}${provider}`; group.append(unknown);
    }
    nodes.push(group);
  }
  const unknown = choices.find(([id]) => id === UNKNOWN_ACCOUNT);
  if (unknown) nodes.push(accountOption(UNKNOWN_ACCOUNT, unknown[1]));
  el<HTMLSelectElement>('filter-scope').replaceChildren(...nodes);
}
export function syncScope() {
  const account = el<HTMLSelectElement>('filter-account').value, provider = el<HTMLSelectElement>('filter-provider').value;
  el<HTMLSelectElement>('filter-scope').value = account === UNKNOWN_ACCOUNT && provider ? `${UNKNOWN_SCOPE}${provider}` : account || (provider ? `${PROVIDER_SCOPE}${provider}` : '');
}
export function dateRange(): { from?: string; to?: string } {
  const range = el<HTMLSelectElement>('filter-range').value, today = localDay(Date.now());
  el('custom-dates').hidden = range !== 'custom';
  datePickers.sync();
  if (range === 'today') return { from: today, to: today };
  if (range === 'yesterday') {
    const date = new Date(Date.now()); date.setDate(date.getDate() - 1);
    const yesterday = localDay(date.getTime()); return { from: yesterday, to: yesterday };
  }
  if (range === 'week') return { from: periodKey(today, 'week'), to: today };
  if (range === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (range === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: today };
  if (range === 'custom') return { from: el<HTMLInputElement>('filter-from').value || undefined, to: el<HTMLInputElement>('filter-to').value || undefined };
  // API daily activity and history assignments use whole local days of the cycle.
  const { cycle } = selectedCycle();
  if (cycle) return { from: localDay(cycle.from), to: localDay(Math.min(cycle.to, Date.now()) - 1) };
  return {};
}
/** Local usage filters. A cycle's usage arrives already windowed, in hourly or daily buckets. */
export const localRange = () => cycleWindow() ? {} : dateRange();
export const usageGrouping = () => cycleWindow() ? 'day' : el<HTMLSelectElement>('filter-group').value as UsageGrouping;
export function accountOption(id: string, choice?: AccountChoice) {
  const option = new Option(choice?.title ?? 'All accounts', id);
  option.title = choice ? [choice.provider && providerLabel(choice.provider), choice.info].filter(Boolean).join(' · ') : 'Every provider and account';
  option.dataset.icon = choice?.provider?.toLowerCase() ?? (choice ? 'question' : 'account');
  if (choice?.provider === 'Antigravity') option.dataset.glyph = String.fromCodePoint(PROVIDER_GLYPHS.gemini);
  else if (choice?.provider) option.dataset.iconSrc = document.body.dataset[`${option.dataset.icon}Icon`] ?? '';
  return option;
}
export function usageFilters(): UsageFilters {
  return { ...localRange(), provider: el<HTMLSelectElement>('filter-provider').value as ConversationProvider || undefined, accountId: el<HTMLSelectElement>('filter-account').value || undefined, model: el<HTMLSelectElement>('filter-model').value || undefined, grouping: usageGrouping() };
}

/** Attach this section's controls. The page calls it once at startup. */
export function bindFilters() {
  el<HTMLSelectElement>('range-more').onchange = () => {
    const value = el<HTMLSelectElement>('range-more').value;
    if (!value) return;
    const select = el<HTMLSelectElement>('filter-range');
    if (select.value !== value) { select.value = value; select.dispatchEvent(new Event('change')); }
  };
  el('cycle-prev').onclick = () => { cycleIndex++; renderUsage(); };
  el('cycle-next').onclick = () => { cycleIndex = Math.max(0, cycleIndex - 1); renderUsage(); };
  el('cycle-current').onclick = () => { cycleIndex = 0; renderUsage(); };
  el<HTMLSelectElement>('default-grouping').onchange = () => {
    const grouping = el<HTMLSelectElement>('default-grouping').value;
    el<HTMLSelectElement>('filter-group').value = grouping; renderUsage(); send('preferences', { grouping });
  };
  for (const id of ['filter-provider', 'filter-account', 'filter-model', 'filter-range', 'filter-group', 'filter-from', 'filter-to']) el(id).onchange = () => {
    if (['filter-provider', 'filter-account', 'filter-range'].includes(id)) cycleIndex = 0;
    if (id === 'filter-account') el<HTMLSelectElement>('filter-provider').value = '';
    // A cycle belongs to one account, so all accounts return to a calendar range.
    if (id === 'filter-account' && !el<HTMLSelectElement>(id).value && cycleWindow()) el<HTMLSelectElement>('filter-range').value = 'today';
    filtersChanged();
  };
  el('filter-scope').onchange = () => {
    const value = el<HTMLSelectElement>('filter-scope').value;
    if (value.startsWith(PROVIDER_SCOPE)) selectScope('', value.slice(PROVIDER_SCOPE.length) as UsageProvider);
    else if (value.startsWith(UNKNOWN_SCOPE)) selectScope(UNKNOWN_ACCOUNT, value.slice(UNKNOWN_SCOPE.length) as UsageProvider);
    else selectScope(value);
  };
  el('reset-filters').onclick = () => {
    for (const id of ['filter-provider', 'filter-account', 'filter-model', 'filter-from', 'filter-to']) el<HTMLInputElement>(id).value = '';
    el<HTMLSelectElement>('filter-range').value = 'today'; el<HTMLSelectElement>('filter-group').value = shared.state?.preferences.grouping ?? 'day';
    cycleIndex = 0; shared.periodLimit = 60; renderUsage(); renderAccounts(); renderQuotaEstimates(); renderQuotaPace();
  };
}
