import { canOpenClaudeLimitResets, claudeLimitResetsHint, claudeLimitResetsLabel } from './core/claude-limit-resets';
import { CLIManagerView } from './cli-manager-view';
import { hoverHints } from './ui/hover-hints';
import { autoHideScrollbars } from './ui/scrollbars';
import { dashboardAccountGroups, emptyTotals, localDay, modelColorSlots, periodKey, usageBreakdown, type TokenTotals, type UsageDay, type UsageDashboardState, type UsageFilters, type UsageGrouping, type UsageProvider } from './core/usage-dashboard';
import { emptyApiCost } from './core/api-pricing';
import { quotaCycleRanges, type QuotaCycleRange, type QuotaCycleWindow } from './core/quota-cycle-ranges';
import type { AccountIdentity, ProviderAccountStatus } from './providers/account-status';
import type { ConversationProvider } from './providers/conversations';
import { PRICING_CHECKED_AT, PRICING_SOURCES, type ApiCost } from './core/api-pricing';
import { findQuotaWindow, mergeQuotaObservations, observeQuotaMeters, quotaCycles, quotaEstimates, quotaMeters, sameQuotaCycle, quotaObservations, quotaTrends, type QuotaTrend } from './core/quota-estimate';
import { UNKNOWN_ACCOUNT, usageAccount, usageAccountLabel, type UsageAccount } from './core/usage-account';
import { apiActivityBreakdown } from './core/api-token-activity';
import { quotaBurnDown, quotaPace, quotaTicks, quotaWindowDuration } from './core/quota-pace';
import { bankedResetDetails } from './core/banked-resets';
import kimiIcon from '../media/kimi.svg?raw';
import { PROVIDER_GLYPHS, compactCountdown, quotaGlyphCharacter, quotaStatuses, resetClock, resetSummary } from './core/quota-status';
import { accountDisplayProfile, accountHeading } from './core/account-display';
import { sameAccountIdentity } from './core/account-identity';
import { quotaAccountHoverHtml } from './core/quota-account-hover';
import { statusBarPreferences, type StatusBarField, type StatusBarPreferences } from './core/status-bar-preferences';
import { ACCOUNT_PROVIDERS, accountProviderName, accountProviderDetail, isAccountProvider, isChatAccount, isKeyAccount, type AccountProvider } from './core/account-providers';
import { validAssignmentScope, type UsageAssignmentScope } from './core/usage-attribution';
import type { CleanupKind } from './core/storage';
import { CheckboxRangeSelection } from './ui/checkbox-range';
import { conversationTime, matchesConversation, type ConversationFilter } from './core/conversation-filter';
import { quotaCycleCharts } from './ui/quota-cycle-charts';
import { observeQuotaCycleStarts, quotaCycleScope } from './core/quota-cycle-start';
import { cliProfileLabel, storageUsageLevel, storageSize } from './core/storage-usage';
import type { CliStorageGroup } from './core/cli-storage';
import { quotaWindowLabel } from './ui/quota-window-label';
import { quotaWindowText } from './core/quota-windows';
import { Dropdowns } from './ui/dropdown';
import { DatePickers } from './ui/date-picker';
import { setModalOpen } from './ui/modal';

interface SettingsWebviewState { sidebarCollapsed?: boolean }
declare function acquireVsCodeApi(): { postMessage(value: unknown): void; getState(): SettingsWebviewState | undefined; setState(value: SettingsWebviewState): void };
autoHideScrollbars();
hoverHints(document, renderStatusBarHover);
const api = acquireVsCodeApi(), send = (type: string, value?: unknown) => api.postMessage({ type, value });
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const dropdowns = new Dropdowns(document.body);
const datePickers = new DatePickers(document.body);
const cliManagerView = new CLIManagerView(el('cli-manager'), el('cli-manager-status'), request => send('cliAction', request), executable => send('copyCLIPath', executable), () => dropdowns.sync(), () => { dropdowns.close(); renderCLIs(); }, accountAppIcon);
const savedViewState = api.getState();
let sidebarCollapsed = savedViewState?.sidebarCollapsed ?? window.innerWidth <= 600;
function syncSidebar() {
  document.body.dataset.sidebarCollapsed = String(sidebarCollapsed);
  const toggle = el<HTMLButtonElement>('sidebar-toggle'), label = sidebarCollapsed ? 'Show tab labels' : 'Hide tab labels';
  toggle.setAttribute('aria-expanded', String(!sidebarCollapsed)); toggle.setAttribute('aria-label', label); toggle.title = label;
  toggle.querySelector('.codicon')!.className = `codicon codicon-${sidebarCollapsed ? 'unfold' : 'fold'}`;
  document.querySelectorAll<HTMLButtonElement>('[data-page]').forEach(button => {
    if (sidebarCollapsed) button.title = button.getAttribute('aria-label')!;
    else button.removeAttribute('title');
  });
}
syncSidebar();
el('sidebar-toggle').onclick = () => {
  dropdowns.close(); sidebarCollapsed = !sidebarCollapsed; syncSidebar();
  api.setState({ ...savedViewState, sidebarCollapsed });
  syncStickyLayout();
};
const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
  const value = document.createElement(tag); if (text !== undefined) value.textContent = text; if (className) value.className = className; return value;
};
/** Compact "Banked resets" summary; the per-reset expiry lines open in a popover on hover, focus or click. */
function bankedResetPopover(resets: Parameters<typeof bankedResetDetails>[0]): HTMLElement | undefined {
  const [summary, ...lines] = bankedResetDetails(resets); if (!summary) return undefined;
  const wrap = node('div', undefined, 'banked-reset');
  if (!lines.length) { wrap.append(node('span', summary, 'muted')); return wrap; }
  const trigger = node('button', summary, 'banked-reset-trigger quiet'); trigger.type = 'button'; trigger.setAttribute('aria-haspopup', 'true'); trigger.setAttribute('aria-expanded', 'false');
  const panel = node('div', undefined, 'banked-reset-popover'); panel.setAttribute('role', 'tooltip');
  for (const line of lines) panel.append(node('p', line));
  let pinned = false, hovered = false;
  const setOpen = (open: boolean) => { wrap.dataset.open = String(open); trigger.setAttribute('aria-expanded', String(open)); };
  wrap.onmouseenter = () => { hovered = true; setOpen(true); };
  wrap.onmouseleave = () => { hovered = false; if (!pinned && !wrap.contains(document.activeElement)) setOpen(false); };
  wrap.addEventListener('focusin', () => setOpen(true));
  wrap.addEventListener('focusout', event => { if (!pinned && !hovered && !wrap.contains(event.relatedTarget as Node | null)) setOpen(false); });
  trigger.onclick = () => { pinned = !pinned; setOpen(pinned); };
  wrap.onkeydown = event => { if (event.key === 'Escape') { pinned = false; trigger.focus(); setOpen(false); event.stopPropagation(); } };
  wrap.append(trigger, panel); return wrap;
}
const numberFormat = new Intl.NumberFormat();
const compactFormat = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const moneyFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const number = (value: number) => numberFormat.format(value);
const compact = (value: number) => compactFormat.format(value);
/** Cents are enough to compare; exact amounts stay in the tooltips. */
const money = (value: number) => value > 0 && value < 0.01 ? '<$0.01' : moneyFormat.format(value);
const costLabel = (cost: ApiCost) => !cost.pricedTokens && cost.unpricedTokens ? 'Unpriced' : `${money(cost.usd)}${cost.unpricedTokens ? ' + unpriced' : ''}`;
let state: UsageDashboardState | undefined, initialized = false, currentPage = 'dashboard';
let currentStoragePage = 'conversations', nativeScanRequested = false;
let periodLimit = 60, modelSignature = '', accountSignature = '';
interface AccountChoice { provider?: UsageProvider; title: string; info: string; sortLabel: string }
const periodOverrides = new Map<string, boolean>(); let allPeriodsExpanded: boolean | undefined, modelSlots = new Map<string, number>();
const openQuotaHistories = new Set<string>();
let conversationLimit = 20, selectedUsageConversation: string | undefined;
let accountPlatform: AccountProvider | '' = '';
let observedSwitchId: string | undefined;
const DASHBOARD_TABS = ['overview', 'quota', 'conversations', 'details'] as const;
type DashboardTab = typeof DASHBOARD_TABS[number];
function showTab(tab: DashboardTab, focus = false) {
  const tabs = document.querySelector<HTMLElement>('.dashboard-toolbar')!, styles = getComputedStyle(tabs);
  const stickyTop = Number.parseFloat(styles.top);
  const changed = tabs.querySelector('[aria-selected=true]')?.getAttribute('data-tab') !== tab;
  const pinned = window.scrollY > 0 && tabs.getBoundingClientRect().top <= stickyTop + 1;
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(button => {
    const selected = button.dataset.tab === tab; button.setAttribute('aria-selected', String(selected)); button.tabIndex = selected ? 0 : -1;
  });
  for (const name of DASHBOARD_TABS) el(`panel-${name}`).hidden = name !== tab;
  if (tab !== 'quota') dropdowns.closeWithin(el('panel-quota'));
  // A pinned tab switch starts at the new panel, even after scrolling deep into the old one.
  if (changed && pinned) {
    const top = el(`panel-${tab}`).getBoundingClientRect().top + window.scrollY - stickyTop - tabs.offsetHeight - (Number.parseFloat(styles.marginBottom) || 0);
    window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
  }
  if (focus) {
    const button = el(`tab-${tab}`);
    button.focus({ preventScroll: true });
    button.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  }
  syncStickyTabs();
}
document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(button => {
  button.onclick = () => showTab(button.dataset.tab as DashboardTab);
  button.onkeydown = event => {
    const index = DASHBOARD_TABS.indexOf(button.dataset.tab as DashboardTab);
    const next = ({ ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: DASHBOARD_TABS.length - 1 } as Record<string, number>)[event.key];
    if (next === undefined) return;
    event.preventDefault(); showTab(DASHBOARD_TABS[(next + DASHBOARD_TABS.length) % DASHBOARD_TABS.length]!, true);
  };
});
const RANGE_CHIPS = [['today', 'Today'], ['week', 'Week'], ['month', 'Month'], ['all', 'All']] as const;
const SECONDARY_RANGES = new Set(['yesterday', 'year', 'custom', 'cycle-5h', 'cycle-weekly']);
function renderRangeChips() {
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
el<HTMLSelectElement>('range-more').onchange = () => {
  const value = el<HTMLSelectElement>('range-more').value;
  if (!value) return;
  const select = el<HTMLSelectElement>('filter-range');
  if (select.value !== value) { select.value = value; select.dispatchEvent(new Event('change')); }
};
let cycleIndex = 0, requestedWindow: { from: number; to: number } | undefined;
/** Reset times jitter between polls; within this tolerance a cycle is the same window. */
const sameWindow = (a: { from: number; to: number }, b: { from: number; to: number }) => Math.abs(a.from - b.from) <= 120000 && Math.abs(a.to - b.to) <= 120000;
function cycleWindow(): QuotaCycleWindow | undefined {
  const value = el<HTMLSelectElement>('filter-range').value;
  return value === 'cycle-5h' ? '5h' : value === 'cycle-weekly' ? 'Weekly' : undefined;
}
const accountProvider = (id: string): ConversationProvider | undefined => {
  try { const provider = JSON.parse(id)[0]; return provider === 'Codex' || provider === 'Claude' ? provider : undefined; } catch { return undefined; }
};
/** A cycle belongs to one account: the chosen one, otherwise the active sign-in of the chosen or active provider. */
function cycleAccount(): { provider: ConversationProvider; id: string } | undefined {
  const id = el<HTMLSelectElement>('filter-account').value, chosen = id && id !== UNKNOWN_ACCOUNT ? accountProvider(id) : undefined;
  if (chosen) return { provider: chosen, id };
  const provider = (el<HTMLSelectElement>('filter-provider').value || state?.activeProvider || 'Codex') as ConversationProvider;
  const account = usageAccount(provider, state?.accounts?.[provider]?.account);
  return account ? { provider, id: account.id } : undefined;
}
function selectedCycle(): { cycles: QuotaCycleRange[]; cycle?: QuotaCycleRange; account?: { provider: ConversationProvider; id: string } } {
  const window = cycleWindow(), account = window ? cycleAccount() : undefined;
  if (!window || !account) return { cycles: [], account };
  const cycles = quotaCycleRanges(account.provider, account.id, window, state?.quotaTicks ?? [], state?.quotaHistory ?? []);
  cycleIndex = Math.max(0, Math.min(cycleIndex, cycles.length - 1));
  return { cycles, cycle: cycles[cycleIndex], account };
}
/** The host aggregates one window at a time, so per-response timestamps never reach the webview. */
function requestCycleUsage(cycle: QuotaCycleRange | undefined) {
  if (!cycle) { if (requestedWindow) { requestedWindow = undefined; send('usageWindow', null); } return; }
  if (requestedWindow && sameWindow(requestedWindow, cycle)) return;
  requestedWindow = { from: cycle.from, to: cycle.to }; send('usageWindow', requestedWindow);
}
function cycleUsage() {
  const { cycle } = selectedCycle(), window = state?.usageWindow;
  return cycle && window && sameWindow(window, cycle) ? window : undefined;
}
const usageDays = () => cycleWindow() ? cycleUsage()?.days ?? [] : state?.data?.days ?? [];
const usageConversations = () => cycleWindow() ? cycleUsage()?.conversations ?? [] : state?.data?.conversations ?? [];
function renderCycleBar() {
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
el('cycle-prev').onclick = () => { cycleIndex++; renderUsage(); };
el('cycle-next').onclick = () => { cycleIndex = Math.max(0, cycleIndex - 1); renderUsage(); };
el('cycle-current').onclick = () => { cycleIndex = 0; renderUsage(); };
/** Local tokens and cost, quota and unattributed tokens for the current selection. */
function renderSummary(filters: UsageFilters, result: ReturnType<typeof usageBreakdown>) {
  const root = el('summary'); root.replaceChildren();
  const card = (label: string, value: string, detail: string | HTMLElement, title?: string) => {
    const item = node('div'), amount = node('strong', value); if (title) amount.title = title;
    item.append(node('span', label), amount, typeof detail === 'string' ? node('small', detail) : detail); root.append(item); return item;
  };
  card('Tokens', compact(result.totals.total), requests(result.totals.requests), number(result.totals.total)).title = 'Recorded by the CLIs on this computer';
  card('API equivalent', costLabel(result.cost), 'Estimate', `${result.cost.usd.toFixed(6)} USD`).title = COST_BASIS;
  const window = cycleWindow(), { cycle, account } = selectedCycle();
  const accountId = window ? account?.id : filters.accountId && filters.accountId !== UNKNOWN_ACCOUNT ? filters.accountId : undefined;
  const rawProvider = (window ? account?.provider : filters.provider) ?? (accountId ? accountProvider(accountId) : undefined) ?? state?.activeProvider ?? 'Codex';
  const provider: ConversationProvider = rawProvider === 'Antigravity' ? 'Codex' : rawProvider;
  const windows = (accountId ? dashboardAccountStatus(provider) : state?.accounts?.[provider])?.quota?.windows ?? [];
  if (window && cycle) {
    const live = cycle.current ? windows.find(row => row.label === (window === '5h' ? '5h' : '7d'))?.usedPercent : undefined, used = live ?? cycle.usedPercent;
    card('Quota used', used === undefined ? '—' : percent(used), quotaWindowLabel(`${window} cycle · ${cycle.current ? 'live reading' : 'highest reading'}`, 'small'));
  } else {
    const tightest = windows.reduce<typeof windows[number] | undefined>((best, row) => !best || row.usedPercent > best.usedPercent ? row : best, undefined);
    const detail = tightest ? quotaWindowLabel(`${providerName(provider)} ${tightest.label}`, 'small') : node('small', `${providerName(provider)} quota unavailable`);
    if (tightest?.resetsAt) detail.append(document.createTextNode(` · resets in ${compactCountdown(tightest.resetsAt)}`));
    card('Quota left', tightest ? percent(Math.max(0, 100 - tightest.usedPercent)) : '—', detail);
  }
  // A selected account hides its provider's unknown history, so show that beside the account's own total.
  const unknownFilters = accountId ? { ...filters, provider, accountId: UNKNOWN_ACCOUNT } : { ...filters, accountId: UNKNOWN_ACCOUNT };
  const unknown = usageBreakdown(usageDays(), unknownFilters).totals.total, base = accountId ? result.totals.total + unknown : result.totals.total;
  if (!unknown) return;
  const item = card('Unknown account', compact(unknown), `${Math.round(unknown / Math.max(1, base) * 100)}% of ${accountId ? `${providerName(provider)} tokens` : 'tokens'}`, number(unknown));
  item.dataset.unknown = 'true'; item.title = 'Tokens without evidence of which account used them';
  // History assignments cover whole days, wider than a cycle, so they are offered outside cycles only.
  if (!window && rawProvider !== 'Antigravity') { const assign = node('button', 'Assign', 'quiet'); assign.onclick = () => openAttribution(accountId ? provider : (filters.provider && filters.provider !== 'Antigravity' ? filters.provider : provider)); item.querySelector('small')!.append(assign); }
}
function showSwitchDialog() {
  const dialog = el<HTMLDialogElement>('account-switch-dialog');
  if (!dialog.open) { if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', ''); }
}
function hideSwitchDialog() {
  const dialog = el<HTMLDialogElement>('account-switch-dialog');
  if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open');
  el('account-switch-view').focus();
}
function skeleton(kind = 'line') {
  const item = node('span', undefined, `skeleton skeleton-${kind}`); item.setAttribute('aria-hidden', 'true'); return item;
}
function loadingRows(root: HTMLElement, rows = 4) {
  const list = node('div', undefined, 'skeleton-rows'); list.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < rows; i++) { const row = node('div', undefined, 'skeleton-row'); row.append(skeleton('line'), skeleton('line'), skeleton('line'), skeleton('line')); list.append(row); }
  root.replaceChildren(list);
}
function loadingAccount(root: HTMLElement) {
  root.append(skeleton('line'), skeleton('caption'), skeleton('meter'), skeleton('caption'), skeleton('meter'));
}
function renderLoading() {
  const summary = el('summary'); summary.replaceChildren();
  for (const label of ['Tokens', 'API equivalent', 'Quota']) {
    const item = node('div'); item.append(node('span', label), skeleton('value'), skeleton('caption')); summary.append(item);
  }
  const totals = el('totals'); totals.replaceChildren();
  for (const label of ['Total tokens', 'API equivalent', 'Uncached input', 'Cache read', 'Output']) {
    const item = node('div'); item.append(node('span', label), skeleton('value'), skeleton('caption')); totals.append(item);
  }
  const chart = el('usage-chart'); chart.replaceChildren(); chart.dataset.single = 'false';
  const bars = node('div', undefined, 'skeleton-chart'); bars.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 9; i++) bars.append(skeleton('bar')); chart.append(bars);
  el('chart-max').textContent = ''; el('chart-mid').textContent = '';
  el('chart-caption').textContent = ''; el('provider-breakdown').replaceChildren();
  el('chart-legend').replaceChildren(); loadingRows(el('period-breakdown')); loadingRows(el('account-breakdown')); loadingRows(el('conversation-breakdown'));
  closeConversationDetails();
}
function assignmentScope(): UsageAssignmentScope {
  return { provider: el<HTMLSelectElement>('attribution-provider').value as ConversationProvider,
    conversationId: el<HTMLSelectElement>('attribution-conversation').value || undefined,
    from: el<HTMLInputElement>('attribution-from').value || undefined, to: el<HTMLInputElement>('attribution-to').value || undefined };
}
function renderAttributionPreview() {
  const scope = assignmentScope(), valid = validAssignmentScope(scope);
  const days = scope.conversationId ? state?.data?.conversations?.find(row => row.provider === scope.provider && row.id === scope.conversationId)?.days ?? [] : state?.data?.days ?? [];
  const totals = usageBreakdown(days.filter(row => !row.account || !!row.accountSource), { grouping: 'day', provider: scope.provider, from: scope.from, to: scope.to }).totals;
  el('attribution-preview').textContent = valid ? `${number(totals.total)} tokens · ${number(totals.requests)} requests eligible. The latest matching assignment applies to existing and future eligible history until removed.`
    : 'Choose a conversation, or enter both dates for all conversations. Dates are inclusive; leave them blank to cover an entire conversation.';
  el<HTMLButtonElement>('attribution-save').disabled = !state?.data || !!state.attributionBusy || !valid || !el<HTMLSelectElement>('attribution-account').value || !totals.total;
}
let attributionOpener: HTMLElement | undefined;
function openAttribution(provider: ConversationProvider, conversationId?: string) {
  attributionOpener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : undefined;
  el<HTMLSelectElement>('attribution-provider').value = provider; renderAttribution();
  el<HTMLSelectElement>('attribution-conversation').value = conversationId ?? '';
  const range = conversationId ? {} : dateRange();
  if (!conversationId) {
    const days = (state?.data?.days ?? []).filter(row => row.provider === provider && (!row.account || !!row.accountSource) &&
      (!range.from || row.day >= range.from) && (!range.to || row.day <= range.to)).map(row => row.day).sort();
    range.from ??= days[0]; range.to ??= days.at(-1);
  }
  el<HTMLInputElement>('attribution-from').value = range.from ?? '';
  el<HTMLInputElement>('attribution-to').value = range.to ?? '';
  renderAttributionPreview();
  const dialog = el<HTMLDialogElement>('attribution-dialog');
  if (!dialog.open) { if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', ''); }
  dropdowns.sync(); dropdowns.focus(el<HTMLSelectElement>('attribution-account'));
}
function closeAttribution() {
  const dialog = el<HTMLDialogElement>('attribution-dialog');
  dropdowns.closeWithin(dialog);
  if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open');
  // Account cards are rebuilt on render, so the opener may be gone; fall back to the Details entry.
  datePickers.sync();
  (attributionOpener?.isConnected ? attributionOpener : el('panel-details').hidden ? document.querySelector<HTMLElement>('[role=tab][aria-selected=true]') : el('attribution-open'))?.focus();
  attributionOpener = undefined;
}
function renderAttribution() {
  const provider = el<HTMLSelectElement>('attribution-provider').value as ConversationProvider;
  const accountSelect = el<HTMLSelectElement>('attribution-account'), previousAccount = accountSelect.value;
  const accounts = new Map<string, string>();
  for (const row of state?.data?.days ?? []) if (row.provider === provider && row.account) accounts.set(row.account.id, usageAccountLabel(row.account));
  const current = usageAccount(provider, state?.accounts?.[provider]?.account);
  if (current) accounts.set(current.id, `${usageAccountLabel(current)} · Active CLI`);
  for (const profile of state?.managedAccounts ?? []) if (profile.provider === provider) {
    const account = usageAccount(provider, profile.status?.account || profile.identity);
    if (account) accounts.set(account.id, `${profile.label} · ${usageAccountLabel(account)}`);
  }
  accountSelect.replaceChildren(new Option('Choose account', ''), new Option('Keep unknown · disable inference', UNKNOWN_ACCOUNT));
  for (const [id, label] of accounts) accountSelect.add(new Option(label, id));
  accountSelect.value = previousAccount === UNKNOWN_ACCOUNT || accounts.has(previousAccount) ? previousAccount : '';
  const conversationSelect = el<HTMLSelectElement>('attribution-conversation'), previousConversation = conversationSelect.value;
  conversationSelect.replaceChildren(new Option('Date range · all conversations', ''));
  for (const row of state?.data?.conversations ?? []) if (row.provider === provider && row.id !== 'unknown') conversationSelect.add(new Option(`${state?.conversationTitles?.[row.key] || row.id} · ${row.project || provider}`, row.id));
  if ([...conversationSelect.options].some(option => option.value === previousConversation)) conversationSelect.value = previousConversation;
  el('attribution-form').setAttribute('aria-busy', String(!!state?.attributionBusy));
  el('attribution-form').querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select').forEach(input => { input.disabled = !!state?.attributionBusy; });
  datePickers.sync();
  el('attribution-status').textContent = state?.attributionBusy ? 'Saving history assignment…' : state?.attributionNotice ?? '';
  el('attribution-error').hidden = !state?.attributionError; el('attribution-error').textContent = state?.attributionError ?? '';
  const list = el('attribution-assignments'), assignments = state?.data?.assignments ?? []; list.replaceChildren();
  el('attribution-entry-summary').textContent = assignments.length ? `${assignments.length} saved ${assignments.length === 1 ? 'assignment' : 'assignments'}` : 'No saved assignments';
  if (!assignments.length) list.append(node('p', 'No saved assignments yet.', 'muted'));
  for (const row of assignments) {
    const item = node('div', undefined, 'attribution-assignment'), label = node('span');
    const scope = row.responseIds ? `${row.responseIds.length} selected responses` : `${row.from || 'Start'} – ${row.to || 'No end date'}`;
    label.textContent = `${row.provider} · ${row.conversationId ? state?.conversationTitles?.[`${row.provider}:${row.conversationId}`] || row.conversationId : 'All conversations'} · ${scope} → ${row.account ? usageAccountLabel(row.account) : 'Keep unknown'} · User confirmed`;
    const remove = node('button', 'Remove assignment', 'quiet'); remove.disabled = !!state?.attributionBusy;
    remove.onclick = () => send('usageAttribution', { action: 'remove', id: row.id }); item.append(label, remove); list.append(item);
  }
  renderAttributionPreview();
  dropdowns.sync();
}
function attributionCaption(days: NonNullable<UsageDashboardState['data']>['days'], filters: UsageFilters) {
  return ([['matched', 'Matched from quota changes'], ['inferred', 'Inferred from session evidence'], ['active', 'Active CLI sign-in'], ['manual', 'User confirmed']] as const).flatMap(([source, label]) => {
    const total = usageBreakdown(days.filter(row => row.accountSource === source), filters).totals.total;
    return total ? [`${label}: ${compact(total)} tokens`] : [];
  }).join(' · ');
}
function renderCLIs() {
  const clis = state?.clis;
  cliManagerView.render({ ...clis, visible: currentPage === 'clis' });
  el<HTMLButtonElement>('cli-refresh').disabled = !!clis?.cliManager?.busy;
  const probe = el<HTMLButtonElement>('probe');
  probe.disabled = !!clis?.checkingProviders || !!clis?.cliManager?.busy || clis?.cliManager?.trusted === false;
  probe.textContent = clis?.checkingProviders ? 'Checking…' : 'Check';
  el('providers').replaceChildren(...(clis?.providers ?? []).map(provider => {
    const item = node('article', undefined, 'provider-check-result');
    item.hidden = provider.provider !== cliManagerView.selectedProvider;
    item.append(node('h3', accountProviderName(provider.provider)), node('p', `${provider.available ? 'Available' : 'Unavailable'}${provider.version ? ` · ${provider.version}` : ''}`, 'muted'));
    if (provider.executable) item.append(node('p', provider.executable, 'provider-check-path'));
    item.append(node('p', provider.detail));
    return item;
  }));
  dropdowns.sync();
  syncStickyTabs();
}
function page(value: string) {
  if (value !== currentPage) dropdowns.close();
  if (value !== 'storage') closeCleanChoices();
  currentPage = value;
  if (value === 'storage') storagePage(currentStoragePage);
  el('dashboard').hidden = value !== 'dashboard'; el('preferences').hidden = value !== 'preferences'; el('storage').hidden = value !== 'storage';
  el('managed-accounts').hidden = value !== 'accounts';
  el('clis').hidden = value !== 'clis';
  renderCLIs();
  datePickers.sync();
  document.querySelectorAll<HTMLButtonElement>('[data-page]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.page === value)));
}
function syncStorageRefresh() {
  const conversations = currentStoragePage === 'conversations';
  const status = conversations ? state?.conversationCleanup?.status : state?.storage?.status;
  el<HTMLButtonElement>('storage-refresh').disabled = status === 'loading' || status === 'cleaning' || (conversations && nativeDeletePending);
}
function storagePage(value: string) {
  if (value !== currentStoragePage) dropdowns.closeWithin(el('storage'));
  if (value === 'conversations') closeCleanChoices();
  currentStoragePage = value;
  el('storage-conversations-page').hidden = value !== 'conversations';
  el('storage-extension-summary').hidden = value === 'conversations';
  el('storage-clean-all').hidden = value === 'conversations';
  syncStorageRefresh();
  el('data-intro').hidden = el('data-app').hidden = value !== 'unused';
  el('storage-restore-page').hidden = value !== 'restore'; el('storage-unused-page').hidden = value !== 'unused';
  datePickers.sync();
  document.querySelectorAll<HTMLButtonElement>('[data-storage-page]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.storagePage === value)));
  if (value === 'conversations' && (!state?.conversationCleanup || state.conversationCleanup.status === 'idle') && !nativeScanRequested) {
    nativeScanRequested = true; send('scanConversations');
  }
}
document.querySelectorAll<HTMLButtonElement>('[data-storage-page]').forEach(button => { button.onclick = () => storagePage(button.dataset.storagePage!); });
document.querySelectorAll<HTMLButtonElement>('[data-page]').forEach(button => { button.onclick = () => { page(button.dataset.page!); if (button.dataset.page === 'clis') send('refreshCLIs'); if (button.dataset.page === 'storage') send('storage'); if (button.dataset.page === 'accounts') send('accountAction', { action: 'refresh' }); }; });
el('accounts-refresh').onclick = () => send('accountAction', { action: 'refresh', force: true });
el('account-switch-view').onclick = showSwitchDialog;
el('account-switch-close').onclick = hideSwitchDialog;
el('account-switch-reload').onclick = () => { hideSwitchDialog(); send('reloadAfterSwitch'); };
el('account-switch-dialog').addEventListener('cancel', event => { event.preventDefault(); hideSwitchDialog(); });
let accountConnectionPending = false;
function accountConnection(open: boolean) {
  const connection = el<HTMLDialogElement>('account-connection');
  dropdowns.close();
  setModalOpen(connection, open); el('account-connect').setAttribute('aria-expanded', String(open));
  if (open) {
    el('account-connection-error').hidden = true;
    const provider = el<HTMLSelectElement>('account-provider');
    if (accountPlatform) provider.value = accountPlatform;
    renderAccountConnection(); dropdowns.focus(provider);
  } else { accountConnectionPending = false; el('account-connect').focus(); }
}
el('account-connect').onclick = () => accountConnection(true);
el('account-connect-close').onclick = () => accountConnection(false);
el('account-connection').addEventListener('cancel', event => { event.preventDefault(); accountConnection(false); });
let accountConnectionBackdropPress = false;
el('account-connection').addEventListener('mousedown', event => { accountConnectionBackdropPress = event.target === event.currentTarget; });
el('account-connection').addEventListener('click', event => { if (accountConnectionBackdropPress && event.target === event.currentTarget) accountConnection(false); accountConnectionBackdropPress = false; });
el('account-provider').onchange = renderAccountConnection;
el('account-search').oninput = renderManagedAccounts;
for (const [id, action] of [['account-add', 'add'], ['account-save', 'importCurrent'], ['account-import', 'importFile']]) el(id!).onclick = () => {
  accountConnectionPending = true; el('account-connection-error').hidden = true;
  send('accountAction', { action, provider: el<HTMLSelectElement>('account-provider').value });
};
function closeConversationDetails() {
  selectedUsageConversation = undefined;
  const dialog = el<HTMLDialogElement>('conversation-detail');
  if (!dialog.open) return;
  if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open');
  const button = el('conversation-breakdown').querySelector<HTMLButtonElement>('.conversation-link[aria-expanded="true"]');
  button?.setAttribute('aria-expanded', 'false');
  (button ?? el('conversation-search')).focus({ preventScroll: true });
}
el('conversation-close').onclick = closeConversationDetails;
el('conversation-detail').addEventListener('cancel', event => { event.preventDefault(); closeConversationDetails(); });
el('conversation-search').oninput = () => { conversationLimit = 20; renderConversations(usageFilters()); };
el('attribution-provider').onchange = renderAttribution;
el('attribution-open').onclick = () => { const p = usageFilters().provider; openAttribution(p && p !== 'Antigravity' ? p : 'Codex'); };
el('attribution-close').onclick = closeAttribution; el('attribution-cancel').onclick = closeAttribution;
el('attribution-dialog').addEventListener('cancel', event => { event.preventDefault(); closeAttribution(); });
// Close on backdrop only when the press also started there, so a drag out of a field keeps the draft.
let attributionBackdropPress = false;
el('attribution-dialog').addEventListener('mousedown', event => { attributionBackdropPress = event.target === event.currentTarget; });
el('attribution-dialog').addEventListener('click', event => { if (attributionBackdropPress && event.target === event.currentTarget) closeAttribution(); attributionBackdropPress = false; });
for (const id of ['attribution-conversation', 'attribution-account', 'attribution-from', 'attribution-to']) el(id).onchange = renderAttributionPreview;
el('attribution-form').onsubmit = event => {
  event.preventDefault();
  const scope = assignmentScope(), accountId = el<HTMLSelectElement>('attribution-account').value;
  if (!state?.attributionBusy && validAssignmentScope(scope) && accountId) send('usageAttribution', { action: 'assign', scope, accountId: accountId === UNKNOWN_ACCOUNT ? null : accountId });
};
el('storage-refresh').onclick = () => send(currentStoragePage === 'conversations' ? 'scanConversations' : 'storage'); el('storage-reveal').onclick = () => send('revealStorage');
for (const [id, action] of [['antivirus-copy-path', 'copyPath'], ['antivirus-copy-command', 'copyCommand'], ['antivirus-open', 'openSecurity'], ['antivirus-dismiss', 'dismiss']] as const) el(id).onclick = () => send('antivirusTip', { action });
const selectedNativeHistory = new Set<string>();
const nativeHistoryRange = new CheckboxRangeSelection();
let nativeHistoryLimit = 100;
let nativeHistoryPreviewToken: string | undefined;
let nativeHistoryOldestFirst = true;
let nativeDeletePending = false;
let nativeListSignature = '';
// The result dialog follows one deletion from the click until the user closes it.
let nativeDialog: { scope: string; startedAt: number; finishedAt?: number } | undefined;
function resetNativeSelection() { selectedNativeHistory.clear(); nativeHistoryRange.reset(); nativeHistoryLimit = 100; renderNativeHistory(state?.conversationCleanup); }
document.querySelectorAll<HTMLButtonElement>('[data-native-preset]').forEach(button => { button.onclick = () => {
  const preset = button.dataset.nativePreset;
  el<HTMLSelectElement>('native-history-age').value = preset === 'old' ? '30' : '0';
  el<HTMLInputElement>('native-history-before').value = ''; el<HTMLSelectElement>('native-history-year').value = '';
  el<HTMLSelectElement>('native-history-archive').value = preset === 'archived' ? 'archived' : '';
  if (preset === 'archived') el<HTMLSelectElement>('native-history-provider').value = 'Codex';
  resetNativeSelection();
}; });
el('native-history-cancel').onclick = () => send('scanConversations');
for (const id of ['native-history-provider', 'native-history-age', 'native-history-before', 'native-history-year', 'native-history-archive', 'native-history-search']) {
  el(id).addEventListener(id.endsWith('search') ? 'input' : 'change', () => {
    if (id === 'native-history-before' && el<HTMLInputElement>(id).value) el<HTMLSelectElement>('native-history-age').value = '0';
    if (id === 'native-history-age') el<HTMLInputElement>('native-history-before').value = '';
    resetNativeSelection();
  });
}
el('native-history-select').onclick = () => { nativeHistoryRange.reset(); for (const row of visibleNativeHistory(state?.conversationCleanup).slice(0, nativeHistoryLimit)) if (!row.blocked) selectedNativeHistory.add(row.key); renderNativeHistory(state?.conversationCleanup); };
el('native-history-clear').onclick = () => { selectedNativeHistory.clear(); nativeHistoryRange.reset(); renderNativeHistory(state?.conversationCleanup); };
el('native-history-list').addEventListener('scroll', () => {
  const list = el('native-history-list'), value = state?.conversationCleanup;
  if (list.hidden || !list.clientHeight || value?.status === 'loading' || value?.status === 'cleaning' || nativeDeletePending || value?.plan) return;
  if (list.scrollHeight - list.scrollTop - list.clientHeight > 160 || visibleNativeHistory(value).length <= nativeHistoryLimit) return;
  nativeHistoryLimit += 10;
  renderNativeHistory(value);
}, { passive: true });
function deleteNativeHistory(request: { keys: string[]; before: number } | { filter: ConversationFilter } | { token: string }, scope: string) {
  if (nativeDeletePending || ('keys' in request && !request.keys.length) || !['ready'].includes(state?.conversationCleanup?.status ?? '')) return;
  nativeDeletePending = true; syncStorageRefresh(); nativeDialog = { scope, startedAt: Date.now() };
  send('deleteConversations', request);
  renderNativeHistory(state?.conversationCleanup);
  const dialog = el<HTMLDialogElement>('native-cleanup-dialog');
  if (!dialog.open) { if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', ''); }
}
function hideNativeDialog() {
  const dialog = el<HTMLDialogElement>('native-cleanup-dialog');
  if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open');
  // A finished run is dismissed for good; a running one can be hidden and keeps going.
  if (nativeDialog?.finishedAt) nativeDialog = undefined;
}
el('native-cleanup-close').onclick = hideNativeDialog;
el('native-cleanup-dialog').addEventListener('cancel', event => { event.preventDefault(); hideNativeDialog(); });
el('native-history-preview').onclick = () => deleteNativeHistory({ keys: [...selectedNativeHistory], before: nativeHistoryFilter().before }, `${plural(selectedNativeHistory.size, 'selected conversation')}`);
el('native-history-delete-matching').onclick = () => deleteNativeHistory({ filter: nativeHistoryFilter() }, nativeFilterDescription());
el('native-history-sort').onclick = () => { nativeHistoryOldestFirst = !nativeHistoryOldestFirst; nativeHistoryRange.reset(); renderNativeHistory(state?.conversationCleanup); };
el('native-history-delete').onclick = () => { const plan = state?.conversationCleanup?.plan; if (plan) deleteNativeHistory({ token: plan.token }, plural(plan.conversations.length, 'reviewed conversation')); };
const selectedHistory = new Set<string>();
const historyRange = new CheckboxRangeSelection();
let historySignature = '';
let historyPreviewToken: string | undefined;
const historyDialog = el<HTMLDialogElement>('storage-history-plan');
const cancelHistory = el<HTMLButtonElement>('storage-history-cancel');
historyDialog.oncancel = event => { event.preventDefault(); cancelHistory.click(); };
el('storage-project').onchange = el('storage-kind').onchange = () => { historyRange.reset(); renderStorageHistories(state?.storage); };
el('storage-select-visible').onclick = () => { historyRange.reset(); for (const group of visibleHistory(state?.storage)) selectedHistory.add(group.id); renderStorageHistories(state?.storage); };
el('storage-clear-selection').onclick = () => { selectedHistory.clear(); historyRange.reset(); renderStorageHistories(state?.storage); };
el('storage-quick-select').onchange = () => {
  const quick = el<HTMLSelectElement>('storage-quick-select'), preset = quick.value as QuickSelect | '';
  quick.value = ''; if (!preset) return;
  selectedHistory.clear(); historyRange.reset(); for (const group of quickSelection(visibleHistory(state?.storage), preset)) selectedHistory.add(group.id);
  renderStorageHistories(state?.storage);
};
el('storage-history-preview').onclick = () => { waitForPreview(); send('previewHistoryDeletion', { ids: [...selectedHistory] }); };
cancelHistory.onclick = () => send('storage');
const toolbarCleanKinds = new Set<CleanupKind>(['checkpoints', 'undo', 'unused']);
let cleanKinds = toolbarCleanKinds;
let cleanChoicesTrigger: HTMLButtonElement;
const cleanDialog = el<HTMLDialogElement>('storage-clean-choices');
let cleanSignature = '';
function closeCleanChoices() {
  if (!cleanDialog.open) return;
  if (typeof cleanDialog.close === 'function') cleanDialog.close(); else cleanDialog.removeAttribute('open');
  el('storage-clean-kinds').replaceChildren();
  cleanSignature = '';
  cleanChoicesTrigger.focus();
}
function openCleanChoices(trigger: HTMLButtonElement, kinds: Set<CleanupKind>) {
  if (cleanDialog.open) return;
  cleanChoicesTrigger = trigger;
  cleanKinds = kinds;
  if (typeof cleanDialog.showModal === 'function') cleanDialog.showModal(); else cleanDialog.setAttribute('open', '');
  renderCleanChoices(state?.storage);
  el('storage-clean-choices-heading').focus();
}
const toolbarCleanup = el<HTMLButtonElement>('storage-clean-all');
const previewCleanup = el<HTMLButtonElement>('storage-preview');
toolbarCleanup.onclick = () => openCleanChoices(toolbarCleanup, toolbarCleanKinds);
previewCleanup.onclick = () => openCleanChoices(previewCleanup, new Set<CleanupKind>(['unused']));
cleanDialog.oncancel = event => { event.preventDefault(); closeCleanChoices(); };
el('storage-clean-choices-cancel').onclick = closeCleanChoices;
el('storage-clean-review').onclick = () => {
  const kinds = chosenCleanKinds(state?.storage);
  if (!kinds.length) return;
  closeCleanChoices();
  waitForPreview();
  send('previewCleanAll', { kinds });
};
el('storage-history-delete').onclick = () => { if (state?.storage?.historyPlan) send('deleteHistory', { token: state.storage.historyPlan.token }); };
el('cli-refresh').onclick = () => send('refreshCLIs');
el('probe').onclick = () => send('probe', { provider: cliManagerView.selectedProvider });
el('open-vscode-settings').onclick = () => send('vscodeSettings'); el('refresh').onclick = () => send('refresh');
el<HTMLInputElement>('show-status-quota').onchange = () => { renderStatusBarPreview(); send('preferences', { showQuotaInStatusBar: el<HTMLInputElement>('show-status-quota').checked }); };
el<HTMLSelectElement>('claude-conversation-target').onchange = () => send('preferences', { claudeConversationTarget: el<HTMLSelectElement>('claude-conversation-target').value });
// Agent text colors: '' (quota status), a theme color id, or #RRGGBB from the custom picker.
const statusBarColorControls = { codexColor: 'codex', claudeColor: 'claude' } as const;
const statusBarColor = (agent: 'codex' | 'claude') => { const select = el<HTMLSelectElement>(`status-bar-${agent}-color`); return select.value === 'custom' ? el<HTMLInputElement>(`status-bar-${agent}-custom`).value : select.value; };
for (const [key, agent] of Object.entries(statusBarColorControls)) {
  const select = el<HTMLSelectElement>(`status-bar-${agent}-color`), custom = el<HTMLInputElement>(`status-bar-${agent}-custom`);
  // The picker's input event only previews; change (picker closed) saves once.
  const save = () => { custom.hidden = select.value !== 'custom'; renderStatusBarPreview(); send('preferences', { statusBar: { [key]: statusBarColor(agent) } }); };
  select.onchange = save; custom.onchange = save; custom.oninput = () => renderStatusBarPreview();
}
/** CSS for a status bar color value: theme ids map to the webview's --vscode-* variables. */
const statusBarCss = (value: string) => !value ? '' : value.startsWith('#') ? value : `var(--vscode-${value.replace('.', '-')})`;
function commitStatusBarApps() {
  const apps = selectedStatusBarApps();
  el<HTMLSelectElement>('status-bar-providers').value = 'custom';
  updateCustomAppsOptionLabel(apps);
  renderStatusBarPreview();
  send('preferences', { statusBar: { providers: 'custom', apps } });
}
function updateCustomAppsOptionLabel(apps: AccountProvider[]) {
  const option = document.getElementById('status-bar-custom-option');
  if (option) option.textContent = apps.length ? apps.map(accountProviderName).join(' · ') : 'Antigravity';
}
for (const [id, key] of [['status-bar-providers', 'providers'], ['status-bar-windows', 'quotaWindows'], ['status-bar-alignment', 'alignment'], ['status-bar-style', 'style']]) {
  el<HTMLSelectElement>(id!).onchange = () => {
    if (key === 'providers') {
      const mode = el<HTMLSelectElement>('status-bar-providers').value as StatusBarPreferences['providers'];
      syncStatusBarAppCheckboxes(mode, state?.preferences.statusBar?.apps ?? ['Codex', 'Claude']);
      if (mode === 'custom') { commitStatusBarApps(); return; }
    }
    renderStatusBarPreview();
    send('preferences', { statusBar: { [key!]: el<HTMLSelectElement>(id!).value } });
  };
}
const statusBarAppsContainer = document.getElementById('status-bar-apps');
let draggedAppChip: HTMLElement | null = null;
statusBarAppsContainer?.querySelectorAll<HTMLElement>('[data-status-app-item]').forEach(chip => {
  chip.addEventListener('dragstart', event => {
    draggedAppChip = chip;
    chip.classList.add('dragging');
    event.dataTransfer?.setData('text/plain', chip.dataset.statusAppItem || '');
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  });
  chip.addEventListener('dragover', event => {
    if (!draggedAppChip || draggedAppChip === chip) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const rect = chip.getBoundingClientRect();
    const after = event.clientX > rect.left + rect.width / 2;
    statusBarAppsContainer.insertBefore(draggedAppChip, after ? chip.nextSibling : chip);
    chip.classList.add('drag-over');
  });
  chip.addEventListener('dragleave', () => chip.classList.remove('drag-over'));
  chip.addEventListener('drop', event => {
    event.preventDefault();
    chip.classList.remove('drag-over');
  });
  chip.addEventListener('dragend', () => {
    chip.classList.remove('dragging');
    statusBarAppsContainer.querySelectorAll('.drag-over').forEach(node => node.classList.remove('drag-over'));
    if (draggedAppChip) {
      draggedAppChip = null;
      commitStatusBarApps();
    }
  });
});
document.querySelectorAll<HTMLInputElement>('[data-status-app]').forEach(input => {
  input.onchange = () => commitStatusBarApps();
});
document.querySelectorAll<HTMLInputElement>('[data-status-field]').forEach(input => {
  input.onchange = () => { renderStatusBarPreview(); send('preferences', { statusBar: { fields: selectedStatusBarFields() } }); };
});
function selectedStatusBarApps(): AccountProvider[] {
  return [...document.querySelectorAll<HTMLInputElement>('#status-bar-apps [data-status-app]:checked')].map(input => input.dataset.statusApp as AccountProvider);
}
function syncStatusBarAppCheckboxes(mode: StatusBarPreferences['providers'], customApps: AccountProvider[] = ['Codex', 'Claude']) {
  const activeApps: AccountProvider[] = mode === 'custom' ? customApps
    : mode === 'both' ? ['Codex', 'Claude']
      : mode === 'claude' ? ['Claude']
        : mode === 'codex' ? ['Codex']
          : [state?.activeProvider ?? 'Codex'];
  updateCustomAppsOptionLabel(mode === 'custom' ? customApps : activeApps);
  if (statusBarAppsContainer) {
    const ordered = [...activeApps, ...ACCOUNT_PROVIDERS.filter(app => !activeApps.includes(app))];
    for (const app of ordered) {
      const chip = statusBarAppsContainer.querySelector<HTMLElement>(`[data-status-app-item="${app}"]`);
      if (chip) statusBarAppsContainer.append(chip);
    }
  }
  document.querySelectorAll<HTMLInputElement>('[data-status-app]').forEach(input => {
    input.checked = activeApps.includes(input.dataset.statusApp as AccountProvider);
  });
}
function selectedStatusBarFields(): StatusBarField[] {
  const selected = [...document.querySelectorAll<HTMLInputElement>('[data-status-field]:checked')].map(input => input.dataset.statusField as StatusBarField);
  // Preserve custom field ordering configured in VS Code settings.
  const previous = state?.preferences.statusBar?.fields ?? [];
  return [...previous.filter(field => selected.includes(field)), ...selected.filter(field => !previous.includes(field))];
}
function renderStatusBarHover(target: Element) {
  const provider = target.getAttribute('data-hover-hint');
  if (!isAccountProvider(provider)) return undefined;
  const content = node('div', undefined, 'quota-account-hover');
  const accounts = { ...state?.desktopAccounts, ...state?.accounts };
  // Only the shared template emits icon syntax. Account strings are already HTML-escaped.
  content.innerHTML = quotaAccountHoverHtml(provider, { ...(state ?? {}), accounts }, 'webview').replace(/\$\(([\w-]+)(~spin)?\)/g, (reference, name: string, spin?: string) => {
    const glyph = quotaGlyphCharacter(reference);
    if (glyph) return `<span class="quota-window-badge" role="img" aria-label="${name.slice(name.lastIndexOf('-') + 1)}">${glyph}</span>`;
    return `<span class="codicon codicon-${name}${spin ? ' codicon-modifier-spin' : ''}" aria-hidden="true"></span>`;
  });
  const avatar = accountAppIcon(provider);
  avatar.classList.add('quota-hover-avatar');
  content.querySelector('.quota-hover-avatar')?.replaceWith(avatar);
  return content;
}
function renderStatusBarPreview() {
  const enabled = el<HTMLInputElement>('show-status-quota').checked, root = el('status-bar-preview'); root.replaceChildren();
  const iconsOnly = el<HTMLSelectElement>('status-bar-style').value === 'icons';
  document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('.status-bar-controls select, .status-bar-controls input:not(#show-status-quota)').forEach(input => { input.disabled = !enabled || (iconsOnly && (input.dataset.statusField !== undefined || input.id === 'status-bar-windows')); });
  dropdowns.sync();
  if (!enabled) { root.append(node('span', 'Status bar hidden', 'muted')); return; }
  const preferences = statusBarPreferences({ providers: el<HTMLSelectElement>('status-bar-providers').value as StatusBarPreferences['providers'], apps: selectedStatusBarApps(), fields: selectedStatusBarFields(), quotaWindows: el<HTMLSelectElement>('status-bar-windows').value as StatusBarPreferences['quotaWindows'], style: el<HTMLSelectElement>('status-bar-style').value as StatusBarPreferences['style'], codexColor: statusBarColor('codex'), claudeColor: statusBarColor('claude') });
  const accounts = { ...state?.desktopAccounts, ...state?.accounts };
  const items = quotaStatuses({ accounts, managedAccounts: state?.managedAccounts, composeProvider: state?.activeProvider }, preferences);
  if (!items.length) { root.append(node('span', 'No apps selected', 'muted')); return; }
  for (const value of items) {
    const item = node('span', undefined, 'status-bar-preview-item');
    const icon = isChatAccount(value.provider) || value.provider === 'Claude Desktop'
      ? providerIcon(value.provider === 'Codex' ? 'Codex' : 'Claude')
      : value.provider === 'Antigravity' ? node('span', String.fromCodePoint(PROVIDER_GLYPHS.gemini), 'status-bar-glyph')
      : isKeyAccount(value.provider) ? node('span', String.fromCodePoint(PROVIDER_GLYPHS.kimi), 'status-bar-glyph')
      : node('span', undefined, `codicon codicon-${value.icon}`);
    icon.setAttribute('aria-hidden', 'true'); item.append(icon);
    item.dataset.hoverHint = value.provider; item.tabIndex = 0;
    const custom = value.provider === 'Claude' || value.provider === 'Claude Desktop' ? preferences.claudeColor : value.provider === 'Codex' ? preferences.codexColor : '';
    const brandColor = value.provider === 'Claude' || value.provider === 'Claude Desktop' ? 'charts.orange' : value.provider === 'Antigravity' ? 'charts.blue' : undefined;
    item.style.color = custom ? statusBarCss(custom) : brandColor ? statusBarCss(brandColor) : value.tone === 'healthy' ? statusBarCss('charts.green') : value.tone === 'loading' ? statusBarCss('charts.blue') : '';
    for (const part of value.label.split(/(\$\([\w-]+\))/).filter(Boolean)) {
      const glyph = quotaGlyphCharacter(part), codicon = /^\$\(([\w-]+)\)$/.exec(part)?.[1];
      if (glyph) item.append(node('span', glyph, 'status-bar-glyph'));
      else if (codicon) { const icon = node('span', undefined, `codicon codicon-${codicon}`); icon.setAttribute('aria-hidden', 'true'); item.append(icon); }
      else item.append(document.createTextNode(part));
    }
    item.setAttribute('role', 'img'); item.setAttribute('aria-label', value.tooltip); root.append(item);
  }
}
el<HTMLSelectElement>('default-grouping').onchange = () => {
  const grouping = el<HTMLSelectElement>('default-grouping').value;
  el<HTMLSelectElement>('filter-group').value = grouping; renderUsage(); send('preferences', { grouping });
};
function filtersChanged() { periodLimit = 60; renderUsage(); renderAccounts(); renderQuotaEstimates(); renderQuotaPace(); }
for (const id of ['filter-provider', 'filter-account', 'filter-model', 'filter-range', 'filter-group', 'filter-from', 'filter-to']) el(id).onchange = () => {
  if (['filter-provider', 'filter-account', 'filter-range'].includes(id)) cycleIndex = 0;
  if (id === 'filter-account') el<HTMLSelectElement>('filter-provider').value = '';
  // A cycle belongs to one account, so all accounts return to a calendar range.
  if (id === 'filter-account' && !el<HTMLSelectElement>(id).value && cycleWindow()) el<HTMLSelectElement>('filter-range').value = 'today';
  filtersChanged();
};
/** The account picker and account cards share one path: an account, every account of one provider, or everything. */
function selectScope(accountId: string, provider: UsageProvider | '' = '') {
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
function renderScopeOptions(choices: Array<[string, AccountChoice]>, providers: ReadonlySet<UsageProvider>, unknownProviders: ReadonlySet<UsageProvider>) {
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
function syncScope() {
  const account = el<HTMLSelectElement>('filter-account').value, provider = el<HTMLSelectElement>('filter-provider').value;
  el<HTMLSelectElement>('filter-scope').value = account === UNKNOWN_ACCOUNT && provider ? `${UNKNOWN_SCOPE}${provider}` : account || (provider ? `${PROVIDER_SCOPE}${provider}` : '');
}
el('filter-scope').onchange = () => {
  const value = el<HTMLSelectElement>('filter-scope').value;
  if (value.startsWith(PROVIDER_SCOPE)) selectScope('', value.slice(PROVIDER_SCOPE.length) as UsageProvider);
  else if (value.startsWith(UNKNOWN_SCOPE)) selectScope(UNKNOWN_ACCOUNT, value.slice(UNKNOWN_SCOPE.length) as UsageProvider);
  else selectScope(value);
};
el('reset-filters').onclick = () => {
  for (const id of ['filter-provider', 'filter-account', 'filter-model', 'filter-from', 'filter-to']) el<HTMLInputElement>(id).value = '';
  el<HTMLSelectElement>('filter-range').value = 'today'; el<HTMLSelectElement>('filter-group').value = state?.preferences.grouping ?? 'day';
  cycleIndex = 0; periodLimit = 60; renderUsage(); renderAccounts(); renderQuotaEstimates(); renderQuotaPace();
};
function dateRange(): { from?: string; to?: string } {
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
const localRange = () => cycleWindow() ? {} : dateRange();
const usageGrouping = () => cycleWindow() ? 'day' : el<HTMLSelectElement>('filter-group').value as UsageGrouping;
const requests = (count: number) => `${number(count)} ${count === 1 ? 'request' : 'requests'}`;
const COST_BASIS = 'Local tokens × API prices · an estimate, not a bill';
/** One cell of a stat strip: label, figure, and a short second line. The exact amount is the figure's tooltip. */
function metric(label: string, value: string | number, detail = '', title = typeof value === 'number' ? number(value) : undefined) {
  const item = node('div'), strong = node('strong', typeof value === 'number' ? compact(value) : value); if (title) strong.title = title;
  item.append(node('span', label), strong); if (detail) item.append(node('small', detail)); return item;
}
const costMetric = (label: string, cost: ApiCost) => {
  const item = metric(label, costLabel(cost), cost.unpricedTokens ? `${compact(cost.unpricedTokens)} tokens unpriced` : 'Estimate', `${cost.usd.toFixed(6)} USD for priced token usage`);
  item.dataset.cost = 'total'; item.title = COST_BASIS; return item;
};
function renderApiActivity(filters: UsageFilters) {
  const root = el('api-activity'); root.replaceChildren();
  const account = dashboardAccountStatus('Codex');
  if (!state || (filters.provider !== 'Claude' && ((!account && state.status === 'loading') || (account?.status === 'loading' && !account.usage)))) {
    loadingRows(root, 2); return;
  }
  const result = apiActivityBreakdown(account, filters);
  if (result.reason) { root.append(node('p', result.reason, 'muted')); return; }
  const identity = usageAccount('Codex', account?.account), usage = result.usage!, summary = usage.summary;
  const identityLine = node('p', `Codex · ${usageAccountLabel(identity)}${account?.status === 'loading' ? ' · Updating, showing the previous snapshot' : ''}`, 'muted api-activity-identity');
  identityLine.title = `Updated ${new Date(usage.updatedAt!).toLocaleString()}`; root.append(identityLine);
  if (result.latestDay) {
    const pending = (filters.to ?? filters.from ?? '') > result.latestDay;
    identityLine.append(node('span', ` · Daily history through ${result.latestDay}${pending ? '; later dates have not been reported yet' : ''}`, 'api-activity-coverage'));
  }
  // Daily server buckets can lag behind active usage. Show the same account's
  // local counts explicitly, without replacing or adding to the API totals.
  if (result.total === undefined && identity) {
    const local = usageBreakdown(state.data?.days ?? [], { ...filters, provider: 'Codex', accountId: identity.id }).totals;
    if (local.requests) {
      const notice = node('div', undefined, 'api-activity-local');
      const badge = node('span', 'Local', 'source-label'); badge.dataset.source = 'Local';
      const amount = node('span', `${compact(local.total)} tokens · ${number(local.requests)} recorded requests in this selection`); amount.title = `${number(local.total)} local tokens`;
      const view = node('button', 'View local breakdown', 'quiet');
      view.onclick = () => el('totals').scrollIntoView({ behavior: 'smooth', block: 'start' });
      notice.append(badge, amount, view); root.append(notice);
    }
  }
  const metrics = node('div', undefined, 'stat-strip'), days = (value: number) => `${number(value)} ${value === 1 ? 'day' : 'days'}`;
  for (const [label, value, detail, format] of [
    ['Selected range', result.total, 'Reported daily buckets only', compact],
    ['Lifetime', summary?.lifetimeTokens, 'Server account lifetime · independent of date filters', compact],
    ['Peak day', summary?.peakDailyTokens, 'Server lifetime peak', compact],
    ['Longest turn', summary?.longestRunningTurnSec, 'Server lifetime maximum', (value: number) => duration(value * 1000)],
    ['Current streak', summary?.currentStreakDays, 'Current server activity', days],
    ['Longest streak', summary?.longestStreakDays, 'Server lifetime maximum', days],
  ] as const) {
    const item = metric(label, value === undefined ? '—' : format(value), value === undefined ? 'Not reported by API' : '', value === undefined ? 'Not reported by API' : number(value));
    item.title = detail; metrics.append(item);
  }
  root.append(metrics);
  const details = node('details', undefined, 'usage-details'); details.append(node('summary', 'API details'));
  details.append(node('p', 'The API timezone is unspecified. Missing days are excluded. Model breakdowns and cost estimates use local history.', 'muted'));
  root.append(details);
  if (filters.model) root.append(node('p', 'Model filter: Local only', 'muted'));
  if (usage.detail) root.append(node('p', usage.detail, 'muted'));
  if (result.periods.length) {
    const rows = node('div', undefined, 'table-wrap');
    table(rows, ['API period', 'Tokens', 'Reported days'], result.periods.slice(-60).reverse().map(row => [row.key, row.tokens, row.days])); details.append(rows);
    if (result.periods.length > 60) details.append(node('p', 'Latest 60 periods shown.', 'muted'));
  } else root.append(node('p', 'The API reported no daily buckets for this range. Local token usage shows what this device recorded.', 'muted'));
  details.append(node('p', 'Claude: local token history, native API quota.', 'muted'));
}
function syncStickyLayout() {
  syncStickyTabs();
}
function syncStickyTabs() {
  for (const tabs of document.querySelectorAll<HTMLElement>('.settings-subnav')) {
    const pinned = !tabs.closest('[hidden]') && window.scrollY > 0 && tabs.getBoundingClientRect().top <= Number.parseFloat(getComputedStyle(tabs).top) + 1;
    tabs.toggleAttribute('data-stuck', pinned);
  }
}
syncStickyLayout(); window.addEventListener('resize', syncStickyLayout);
let stickyFrame: number | undefined;
window.addEventListener('scroll', () => {
  stickyFrame ??= requestAnimationFrame(() => { stickyFrame = undefined; syncStickyTabs(); });
}, { passive: true });
if (typeof ResizeObserver !== 'undefined') {
  const observer = new ResizeObserver(syncStickyLayout);
  observer.observe(el('settings-sidebar')); observer.observe(el('account-picker'));
  for (const id of ['dashboard', 'managed-accounts', 'clis', 'preferences', 'storage']) observer.observe(el(id));
}
const providerLabel = (provider: UsageProvider) => provider === 'Claude' ? 'Claude Code' : provider === 'Antigravity' ? 'Gemini' : provider;
function accountOption(id: string, choice?: AccountChoice) {
  const option = new Option(choice?.title ?? 'All accounts', id);
  option.title = choice ? [choice.provider && providerLabel(choice.provider), choice.info].filter(Boolean).join(' · ') : 'Every provider and account';
  option.dataset.icon = choice?.provider?.toLowerCase() ?? (choice ? 'question' : 'account');
  if (choice?.provider === 'Antigravity') option.dataset.glyph = String.fromCodePoint(PROVIDER_GLYPHS.gemini);
  else if (choice?.provider) option.dataset.iconSrc = document.body.dataset[`${option.dataset.icon}Icon`] ?? '';
  return option;
}
function providerIcon(provider: UsageProvider) {
  if (provider === 'Antigravity') {
    const glyph = node('span', String.fromCodePoint(PROVIDER_GLYPHS.gemini), 'provider-icon status-bar-glyph');
    glyph.dataset.provider = provider; glyph.setAttribute('aria-hidden', 'true');
    return glyph;
  }
  const image = node('img', undefined, 'provider-icon'); image.alt = ''; image.dataset.provider = provider;
  image.src = document.body.dataset[`${provider.toLowerCase()}Icon`] ?? ''; return image;
}
function table(root: HTMLElement, headers: string[], rows: Array<Array<string | number>>, firstNumeric = 1) {
  root.replaceChildren();
  if (!rows.length) { root.append(node('p', 'No recorded usage matches these filters.', 'empty')); return; }
  const table = node('table'), head = node('thead'), heading = node('tr'), body = node('tbody');
  headers.forEach((text, index) => { const cell = node('th', text, index >= firstNumeric ? 'numeric' : ''); cell.scope = 'col'; heading.append(cell); });
  head.append(heading);
  for (const row of rows) {
    const line = node('tr');
    row.forEach((value, index) => {
      const cell = node('td', typeof value === 'number' ? compact(value) : value, index >= firstNumeric ? 'numeric' : index === 0 ? headers[0] === 'Model' ? 'model-name' : 'period-name' : '');
      if (typeof value === 'number') cell.title = number(value);
      if (headers[index] === 'API USD') cell.classList.add('numeric');
      if (headers[index] === 'Total') cell.classList.add('total-cell');
      line.append(cell);
    });
    body.append(line);
  }
  table.append(head, body); root.append(table);
}
function claudeResetControls(provider: string, status?: ProviderAccountStatus) {
  if (provider !== 'Claude' || !canOpenClaudeLimitResets(status?.account)) return undefined;
  const root = node('div', undefined, 'quota-reset-controls'), button = node('button', claudeLimitResetsLabel, 'quiet');
  button.dataset.claudeLimitResets = ''; button.onclick = () => send('claudeLimitResets');
  root.append(button, node('p', claudeLimitResetsHint(status?.account), 'muted'));
  return root;
}
function codexResetControls(provider: string, status?: ProviderAccountStatus) {
  const identity = usageAccount('Codex', status?.account), current = usageAccount('Codex', state?.accounts?.Codex?.account);
  if (provider !== 'Codex' || !identity || identity.id !== current?.id) return undefined;
  const count = status?.quota?.bankedResets?.availableCount, root = node('div', undefined, 'quota-reset-controls');
  const button = node('button', 'Reset usage · uses 1 reset', 'quiet'); button.dataset.resetUsage = 'Codex';
  button.disabled = !!state?.accountsBusy || !!state?.accountSwitchBlocked || status?.status !== 'ready' || !!status?.quotaCached || !count;
  button.title = state?.accountSwitchBlocked || (count ? `${count} earned resets available. Uses one to restore eligible Codex quota.` : 'No earned resets available. Refresh quota to check.');
  button.onclick = () => { button.disabled = true; send('accountAction', { action: 'resetUsage', provider: 'Codex' }); }; root.append(button);
  const message = state?.accountsError || state?.accountsNotice;
  if (message) { const notice = node('p', message, state?.accountsError ? 'quota-history-error' : 'muted'); notice.setAttribute('role', state?.accountsError ? 'alert' : 'status'); root.append(notice); }
  return root;
}
function renderAccountHeading(provider: AccountProvider, identity?: AccountIdentity, label?: string, status?: { text: string; state: string }, fallback?: string) {
  const display = accountHeading(provider, identity, label ?? accountDisplayProfile(provider, identity, state?.managedAccounts)?.label, fallback);
  const heading = node('div', undefined, 'managed-account-heading'), icon = node('div', undefined, 'account-app-icon'); icon.append(accountAppIcon(provider));
  const copy = node('div', undefined, 'managed-account-copy'), title = node('h3', undefined, 'account-heading-title');
  title.append(node('span', display.title, 'account-heading-identity'));
  if (display.plan) title.append(node('span', display.plan, 'account-plan'));
  copy.append(title, node('span', display.description, 'muted account-heading-description')); heading.append(icon, copy);
  if (status) { const chip = node('span', status.text, 'account-state'); chip.dataset.state = status.state; heading.append(chip); }
  return heading;
}
function currentAccountActive(provider: UsageProvider, identity?: AccountIdentity) {
  const current = provider === 'Antigravity' ? state?.desktopAccounts?.Antigravity?.account : state?.accounts?.[provider]?.account;
  return !!identity?.signedIn && (identity === current || sameAccountIdentity(identity, current));
}
function renderAccounts() {
  const root = el('accounts'); root.replaceChildren();
  const hasAntigravity = !!state?.desktopAccounts?.Antigravity || !!(state?.managedAccounts ?? []).some(profile => profile.provider === 'Antigravity') || usageDays().some(row => row.provider === 'Antigravity');
  for (const provider of (hasAntigravity ? ['Codex', 'Claude', 'Antigravity'] : ['Codex', 'Claude']) as UsageProvider[]) {
    if (!accountInScope(provider) || missingAntigravity(provider)) continue;
    const status = dashboardAccountStatus(provider), account = status?.account, item = node('article');
    const active = currentAccountActive(provider, account); item.classList.add('account-card'); item.dataset.active = String(active);
    item.append(renderAccountHeading(provider, account, undefined, active ? { text: 'Active', state: 'active' } : undefined, status?.status === 'error' ? 'Account unavailable' : 'Account not loaded'));
    if ((!state || status?.status === 'loading' || (state.status === 'loading' && !status)) && !account && !status?.quota) {
      item.querySelector('.account-heading-identity')!.replaceChildren(skeleton('caption'));
      const loading = node('div', undefined, 'account-windows'); loadingAccount(loading); item.append(loading); root.append(item); continue;
    }
    const windows = node('div', undefined, 'account-windows');
    for (const window of status?.quota?.windows ?? []) {
      const row = node('div', undefined, 'account-window'); row.dataset.low = String(window.usedPercent >= 90);
      const remaining = Math.max(0, 100 - window.usedPercent), label = node('div', undefined, 'account-window-label'); const name = node('span', quotaWindowText(window.label));
      if (window.resetsAt) { name.append(node('span', ` · ${resetSummary(window.resetsAt)}`)); name.title = `Resets ${new Date(window.resetsAt).toLocaleString()}`; }
      label.append(name, node('strong', `${Math.round(remaining * 10) / 10}% left`));
      const meter = node('progress'); meter.max = 100; meter.value = remaining; meter.setAttribute('aria-label', `${provider} ${window.label} quota remaining`);
      row.append(label, meter); windows.append(row);
    }
    if (!windows.children.length) windows.append(node('span', status?.quota?.detail || status?.error || 'Quota unavailable', 'muted'));
    if (status?.status === 'loading') windows.append(node('span', 'Updating…', 'muted'));
    item.append(windows); root.append(item);
  }
}
function dashboardStatuses(): Array<{ provider: UsageProvider; status: ProviderAccountStatus; label?: string; active?: boolean }> {
  return [...(['Codex', 'Claude'] as const).flatMap(provider => state?.accounts?.[provider] ? [{ provider, status: state.accounts[provider]!, active: true }] : []),
    ...(state?.desktopAccounts?.Antigravity ? [{ provider: 'Antigravity' as const, status: state.desktopAccounts.Antigravity, active: true }] : []),
    ...(state?.managedAccounts ?? []).filter(profile => isChatAccount(profile.provider) || profile.provider === 'Antigravity').map(profile => ({ provider: profile.provider as UsageProvider, label: profile.label, active: profile.active, status: profile.status ?? { status: 'loading' as const, account: profile.identity } }))];
}
function dashboardGroups(filters: UsageFilters = { grouping: 'day' }) {
  return dashboardAccountGroups(usageDays(), filters, dashboardStatuses());
}
/** A saved Antigravity account whose app has reported nothing yet has no quota to show, so its cards would be empty. */
const missingAntigravity = (provider: UsageProvider) => provider === 'Antigravity' && !dashboardAccountStatus(provider);
function accountInScope(provider: UsageProvider) {
  const id = el<HTMLSelectElement>('filter-account').value;
  return !id || dashboardGroups().some(row => row.provider === provider && (row.account?.id ?? UNKNOWN_ACCOUNT) === id);
}
function dashboardAccountStatus(provider: UsageProvider): ProviderAccountStatus | undefined {
  const id = el<HTMLSelectElement>('filter-account').value;
  const fallback = provider === 'Antigravity' ? state?.desktopAccounts?.Antigravity : state?.accounts?.[provider];
  if (!id) return fallback;
  const group = dashboardGroups().find(row => row.provider === provider && row.account?.id === id);
  if (!group) return undefined;
  if (group.status) return group.status;
  const account = group.account!, plan = [...(state?.quotaHistory ?? [])].reverse().find(row => row.provider === provider && row.accountId === id)?.plan;
  return { status: 'ready', account: { signedIn: true, method: account.method, email: account.email, id: account.nativeAccountId, organization: account.organization, plan } };
}
function scopedQuotaObservations(provider: UsageProvider, account = dashboardAccountStatus(provider)) {
  const active = usageAccount(provider, provider === 'Antigravity' ? state?.desktopAccounts?.Antigravity?.account : state?.accounts?.[provider]?.account)?.id;
  return quotaObservations(provider, account, state?.data, Date.now(), currentQuotaCycleStarts(provider, account)).filter(row => row.source !== 'Device' || row.accountId === active);
}
function currentQuotaCycleStarts(provider: UsageProvider, account = dashboardAccountStatus(provider)) {
  return state?.quotaCycleStarts === undefined ? undefined : observeQuotaCycleStarts(state.quotaCycleStarts, quotaTicks(provider, account));
}
function renderAccountGroups(filters: UsageFilters) {
  const selected = !!filters.accountId;
  el('account-overview').hidden = selected;
  const root = el('account-groups'); root.replaceChildren();
  const renderedGroups = dashboardGroups(filters), largest = Math.max(1, ...renderedGroups.map(group => group.totals.total));
  /** The whole row opens the account; the arrow is its keyboard and screen-reader target. */
  const opener = (item: HTMLElement, label: string, open: () => void) => {
    const button = node('button', undefined, 'quiet account-group-open'), icon = node('span', undefined, 'codicon codicon-chevron-right');
    icon.setAttribute('aria-hidden', 'true'); button.setAttribute('aria-label', `${label}: ${item.querySelector('.account-heading-identity')?.textContent ?? ''}`); button.title = label; button.append(icon);
    item.onclick = event => { if (event.target instanceof Element && event.target.closest('button') !== null && !button.contains(event.target)) return; open(); };
    return button;
  };
  for (const group of renderedGroups) {
    const id = group.account?.id ?? UNKNOWN_ACCOUNT, item = node('article', undefined, 'account-group'); item.dataset.provider = group.provider;
    item.dataset.active = String(!!group.active);
    const historical = group.account;
    const identity = group.status?.account ?? (historical ? { signedIn: true, email: historical.email, method: historical.method, organization: historical.organization, id: historical.nativeAccountId } : undefined);
    const heading = renderAccountHeading(group.provider, identity, group.label, group.active ? { text: 'Active', state: 'active' } : undefined);
    const used = group.totals.total > 0, share = node('div', undefined, 'account-share'), fill = node('span');
    fill.style.width = `${group.totals.total / largest * 100}%`; share.append(fill); share.hidden = !used;
    const amount = node('strong', used ? compact(group.totals.total) : 'No usage', 'account-group-tokens'); amount.title = `${number(group.totals.total)} local tokens`;
    item.dataset.empty = String(!used);
    const meta = node('span', used ? `${requests(group.totals.requests)} · ${costLabel(group.cost)}` : '', 'muted account-group-meta');
    item.append(heading, share, amount, meta);
    if (group.provider === 'Antigravity' && group.status?.quota?.windows?.length) {
      const meters = node('div', undefined, 'managed-account-quota');
      for (const window of group.status.quota.windows) {
        const row = node('div'), label = node('span', `${quotaWindowText(window.label)} · ${Math.round((100 - window.usedPercent) * 10) / 10}% left`), meter = node('progress');
        meter.max = 100; meter.value = Math.max(0, 100 - window.usedPercent); meter.setAttribute('aria-label', `${group.label || 'Gemini'} ${window.label} quota remaining`);
        if (window.resetsAt) label.title = `Resets ${new Date(window.resetsAt).toLocaleString()}`;
        row.append(label, meter); meters.append(row);
      }
      item.append(meters);
    }
    const source = attributionCaption(usageDays(), { ...filters, provider: group.provider, accountId: id });
    if (source) item.append(node('p', source, 'muted'));
    const actions = node('div', undefined, 'actions');
    if ((!group.account || source) && group.provider !== 'Antigravity') {
      if (!group.account && group.provider === 'Claude') item.append(node('p', 'Claude transcripts without account identity stay unknown until you assign them.', 'muted'));
      const assign = node('button', 'Assign history', 'quiet'); assign.onclick = () => openAttribution(group.provider as ConversationProvider); actions.append(assign);
    }
    // Unknown history is grouped per provider here, so it keeps its provider; a known account implies one.
    actions.prepend(opener(item, 'View usage', () => { selectScope(id, group.account ? '' : group.provider); el('dashboard').scrollIntoView?.({ block: 'start' }); }));
    item.append(actions); root.append(item);
  }
  if (!filters.provider && !filters.accountId && !filters.model) for (const profile of state?.managedAccounts ?? []) {
    if (isChatAccount(profile.provider)) continue;
    if (profile.provider === 'Antigravity') {
      const account = usageAccount('Antigravity', profile.status?.account || profile.identity, profile.label);
      if (account && renderedGroups.some(group => group.provider === 'Antigravity' && group.account?.id === account.id)) continue;
    }
    const item = node('article', undefined, 'account-group'); item.dataset.kind = 'ide'; item.dataset.active = String(!!profile.active);
    item.append(renderAccountHeading(profile.provider, profile.status?.account || profile.identity, profile.label, profile.active ? { text: 'Active', state: 'active' } : undefined));
    item.append(node('span', isKeyAccount(profile.provider) ? profile.status?.quota?.credits || 'Token usage is not tracked for API keys' : 'Usage is shown in the app', 'muted account-group-meta'));
    const actions = node('div', undefined, 'actions');
    actions.append(opener(item, 'Manage account', () => { accountPlatform = profile.provider; page('accounts'); renderManagedAccounts(); })); item.append(actions); root.append(item);
  }
  if (!root.children.length) root.append(node('p', state?.status === 'loading' ? 'Loading accounts…' : 'No account usage in this selection.', 'empty'));
}
function accountAppIcon(provider: AccountProvider) {
  if (isChatAccount(provider)) return providerIcon(provider);
  if (provider === 'Claude Desktop') return providerIcon('Claude');
  const mark = node('span', provider === 'Cursor' ? '↗' : isKeyAccount(provider) ? undefined : '✦', 'account-app-mark'); if (isKeyAccount(provider)) mark.innerHTML = kimiIcon; mark.dataset.provider = provider; mark.setAttribute('aria-hidden', 'true'); return mark;
}
function renderAccountConnection() {
  const provider = el<HTMLSelectElement>('account-provider').value as AccountProvider;
  el('account-add').textContent = isChatAccount(provider) ? 'Sign in' : isKeyAccount(provider) ? 'Enter API key' : `Open ${provider}`;
  el('account-connection-detail').textContent = provider === 'Kimi Code' ? 'Enter the API key of your Kimi Code plan to see its 5-hour, weekly and monthly quota. The key is saved on this computer.' : provider === 'Kimi Platform' ? 'Enter an API key from the official Kimi Platform (pay as you go) to see its balance. The key is saved on this computer.' : isChatAccount(provider) ? 'Sign in in a separate CLI profile, or save the account you already use.' : provider === 'Claude Desktop' ? 'Sign in in Claude Desktop, quit it (including its tray icon), then save its current sign-in here. Quota stays in the app.' : provider === 'Antigravity' ? 'Sign in in Antigravity, then save its current sign-in here. Active quota is read via the official agy CLI; close all Antigravity windows and CLI sessions before switching.' : `Sign in in ${provider}, then save its current sign-in here. Quota stays in the app.`;
  el('account-import').title = isChatAccount(provider) ? 'Import native CLI account JSON' : provider === 'Claude Desktop' ? 'Claude Desktop sign-ins are saved from the app, not imported' : 'Import an AgentTandem desktop sign-in JSON';
  // Claude Desktop saves a whole profile folder bound to this computer, never a JSON file.
  el<HTMLButtonElement>('account-import').hidden = provider === 'Claude Desktop' || isKeyAccount(provider);
  el<HTMLButtonElement>('account-save').hidden = isKeyAccount(provider);
  dropdowns.sync();
}
function renderManagedAccounts() {
  const root = el('managed-account-list'); root.replaceChildren();
  const busy = !!state?.accountsBusy;
  el('account-connection').setAttribute('aria-busy', String(busy));
  el('account-connection-status').textContent = busy ? 'Updating accounts…' : '';
  for (const id of ['accounts-refresh', 'account-add', 'account-save', 'account-import', 'account-provider', 'account-connect']) el<HTMLButtonElement>(id).disabled = busy;
  // Background passes run often and can take a minute. Only a requested refresh blocks another one.
  const renewing = state?.accountsRenewing, refreshing = !!state?.accountsRefreshing || !!renewing;
  el<HTMLButtonElement>('accounts-refresh').disabled = busy || !!renewing;
  el('accounts-refresh').querySelector('.codicon')?.classList.toggle('codicon-modifier-spin', renewing === 'all');
  el('managed-accounts').setAttribute('aria-busy', String(busy || refreshing)); renderAccountConnection();
  el('accounts-notice').textContent = busy ? 'Updating accounts…' : refreshing ? 'Refreshing sign-ins and quota…' : state?.accountsError ? '' : state?.accountSwitchBlocked || state?.accountsNotice || '';
  el('accounts-error').hidden = !state?.accountsError; el('accounts-error').textContent = state?.accountsError || '';
  const all = state?.managedAccounts ?? [], platforms = el('account-platforms'); platforms.replaceChildren();
  for (const provider of ['', ...ACCOUNT_PROVIDERS] as const) {
    const button = node('button', undefined, 'account-platform'); button.setAttribute('aria-pressed', String(accountPlatform === provider));
    if (provider) button.append(accountAppIcon(provider)); else { const icon = node('span', undefined, 'codicon codicon-apps'); icon.setAttribute('aria-hidden', 'true'); button.append(icon); }
    button.append(node('span', provider ? accountProviderName(provider) : 'All apps'), node('small', String(all.filter(row => !provider || row.provider === provider).length)));
    button.onclick = () => { accountPlatform = provider; renderManagedAccounts(); if (el<HTMLDialogElement>('account-connection').open && provider) { el<HTMLSelectElement>('account-provider').value = provider; renderAccountConnection(); } };
    platforms.append(button);
  }
  const search = el<HTMLInputElement>('account-search').value.trim().toLowerCase();
  const profiles = all.filter(row => (!accountPlatform || row.provider === accountPlatform) && (!search || [row.label, row.provider, row.identity?.email, row.status?.account?.email, row.identity?.plan].join(' ').toLowerCase().includes(search))).sort((a, b) => Number(!!b.active) - Number(!!a.active) || a.provider.localeCompare(b.provider) || a.label.localeCompare(b.label));
  el('account-count').textContent = `${profiles.length}${profiles.length !== all.length ? ` / ${all.length}` : ''}`;
  if (!profiles.length) {
    const empty = node('div', undefined, 'account-empty'); empty.append(node('span', undefined, 'codicon codicon-account'), node('h3', all.length ? 'No matching accounts' : 'Keep your accounts together'), node('p', all.length ? 'Try another app or search.' : 'Add a sign-in or save the account already open in your CLI or editor.', 'muted'));
    const add = node('button', all.length ? 'Clear filters' : 'Add your first account', 'quiet'); add.disabled = busy; add.onclick = () => { if (all.length) { accountPlatform = ''; el<HTMLInputElement>('account-search').value = ''; renderManagedAccounts(); } else accountConnection(true); }; empty.append(add); root.append(empty); return;
  }
  for (const profile of profiles) {
    const item = node('article', undefined, 'managed-account'); item.dataset.active = String(!!profile.active); item.dataset.provider = profile.provider;
    const identity = profile.status?.account || profile.identity;
    const statusText = profile.active ? 'Active' : profile.status?.status === 'error' ? 'Needs attention' : identity?.signedIn ? 'Saved' : 'Not signed in';
    const heading = renderAccountHeading(profile.provider, identity, profile.label, { text: statusText, state: profile.active ? 'active' : profile.status?.status === 'error' ? 'error' : 'saved' });
    item.append(heading);
    const windows = node('div', undefined, 'managed-account-quota');
    for (const window of profile.status?.quota?.windows ?? []) {
      const row = node('div'), label = node('span', `${quotaWindowText(window.label)} · ${Math.round((100 - window.usedPercent) * 10) / 10}% left`), meter = node('progress'); meter.max = 100; meter.value = Math.max(0, 100 - window.usedPercent); meter.setAttribute('aria-label', `${profile.label} ${window.label} quota remaining`);
      if (window.resetsAt) label.title = `Resets ${new Date(window.resetsAt).toLocaleString()}`;
      row.append(label, meter);
      const tick = (isChatAccount(profile.provider) || profile.provider === 'Antigravity') ? quotaTicks(profile.provider as UsageProvider, profile.status).find(t => t.windowId === window.id) : undefined;
      if (isChatAccount(profile.provider)) {
        const rate = tick ? quotaPace(state?.quotaTicks ?? [], tick).percentPerHour : undefined;
        const percentPerHour = rate !== undefined && Number.isFinite(rate) ? rate : 0;
        row.append(node('small', `${number(Math.round(percentPerHour * 10) / 10)}% / hour`, 'muted'));
      }
      windows.append(row);
    }
    if (isKeyAccount(profile.provider) && profile.status?.quota?.credits) windows.append(node('p', profile.status.quota.credits));
    { const banked = bankedResetPopover(profile.status?.quota?.bankedResets); if (banked) windows.append(banked); }
    // Cached quota must not hide why a refresh failed.
    if (windows.children.length && profile.status?.status === 'error' && profile.status.error) windows.append(node('p', profile.status.error, 'account-error'));
    const reset = profile.active && codexResetControls(profile.provider, profile.status); if (reset) windows.append(reset);
    if (!windows.children.length) windows.append(node('p', profile.status?.error || (isKeyAccount(profile.provider) ? profile.status?.quota?.detail || 'Refresh to check this API key' : isChatAccount(profile.provider) ? profile.status?.quota?.detail || 'Refresh to check sign-in and quota' : profile.provider === 'Antigravity' ? profile.status?.quota?.detail || (profile.active ? 'Refresh to check Antigravity quota via agy CLI' : 'Quota cached when active · switch to refresh') : profile.provider === 'Cursor' ? profile.status?.quota?.detail || (profile.active ? 'Refresh to check Cursor quota' : 'Quota cached when active · switch to refresh') : 'Sign-in saved locally · quota in app'), 'muted'));
    const limitResets = profile.active && claudeResetControls(profile.provider, profile.status); if (limitResets) windows.append(limitResets);
    item.append(windows);
    const deadline = signInDeadline(profile.signInExpiresAt); if (deadline) item.append(deadline);
    const actions = node('div', undefined, 'actions'), keyed = isKeyAccount(profile.provider);
    for (const [action, label] of [['switch', profile.active ? 'Active' : keyed ? 'Show in status bar' : 'Switch account'], ['refreshAccount', 'Refresh'], [isChatAccount(profile.provider) || keyed ? 'login' : 'open', keyed ? 'Update key' : isChatAccount(profile.provider) ? 'Sign in' : 'Open app'], ['rename', 'Rename'], ['remove', 'Remove']]) {
      const switching = action === 'switch' && state?.accountSwitch?.status === 'running' && state.accountSwitch.profileId === profile.id;
      const renewingRow = action === 'refreshAccount' && renewing === profile.id;
      const button = node('button', switching ? 'Switching…' : renewingRow ? 'Refreshing…' : label, action === 'switch' ? '' : 'quiet'); button.disabled = busy || (action === 'switch' && (!!profile.active || !!state?.accountSwitchBlocked)) || (action === 'refreshAccount' && !!renewing);
      if (action === 'refreshAccount') button.title = keyed ? 'Read quota with this API key' : profile.active ? (profile.provider === 'Antigravity' ? 'Refresh active Antigravity quota via agy CLI' : profile.provider === 'Cursor' ? 'Refresh active Cursor quota' : 'Read this account from the active CLI sign-in') : isChatAccount(profile.provider) ? 'Renew this saved sign-in now and refresh its quota' : profile.provider === 'Antigravity' ? 'Check this saved sign-in locally (inactive accounts are never polled)' : 'Check this saved sign-in';
      if (switching || renewingRow) { const spinner = node('span', undefined, 'codicon codicon-loading account-switch-spinner'); spinner.setAttribute('aria-hidden', 'true'); button.prepend(spinner); }
      button.onclick = () => send('accountAction', { action, id: profile.id });
      if (action === 'switch') button.title = state?.accountSwitchBlocked || (keyed ? 'Show this API key in the status bar' : isChatAccount(profile.provider) ? 'Updates the default native CLI sign-in' : profile.provider === 'Claude Desktop' ? 'Quit Claude Desktop (including its tray icon), switch, then reopen' : profile.provider === 'Antigravity' ? 'Close all Antigravity windows and CLI sessions, switch, then reopen' : 'Close all app windows, switch, then reopen');
      if (action === 'remove') button.classList.add('account-remove');
      actions.append(button);
    }
    item.append(actions); const footer = node('small', profile.status?.updatedAt ? `${profile.status.quotaCached ? 'Cached quota' : 'Checked'} ${new Date(profile.status.updatedAt).toLocaleString()}` : accountProviderDetail(profile.provider), 'account-checked muted'); item.append(footer); root.append(item);
  }
}
/** Claude's refresh token expires on a fixed date set at sign-in; renewing tokens does not move it. */
function signInDeadline(expiresAt?: number) {
  if (!expiresAt) return;
  const days = (expiresAt - Date.now()) / 86400000, date = new Date(expiresAt).toLocaleDateString();
  const line = node('small', days <= 0 ? `Sign-in expired ${date}. Sign in again to keep this account.` : `Sign-in valid until ${date} · ${days < 1 ? 'less than a day' : `${Math.floor(days)} day${Math.floor(days) === 1 ? '' : 's'}`} left`, 'account-deadline muted');
  line.dataset.level = days <= 0 ? 'expired' : days <= 3 ? 'low' : 'ok';
  line.title = 'Set when you signed in. Refreshing renews the access token but cannot extend this date; Sign in again before it passes.';
  return line;
}
function renderAccountSwitch() {
  const operation = state?.accountSwitch; el('account-switch-view').hidden = !operation;
  if (!operation) return;
  const running = operation.status === 'running';
  el('account-switch-view').textContent = running ? 'View switch progress' : 'View switch log';
  const title = operation.status === 'success' ? 'Account switched' : running ? 'Switching account' : operation.outcome === 'switched' ? 'Switched · refresh failed' : 'Switch failed';
  el('account-switch-title').textContent = title;
  el('account-switch-target').textContent = [operation.provider && accountProviderName(operation.provider), operation.label].filter(Boolean).join(' · ');
  el('account-switch-icon').className = `codicon codicon-${running ? 'loading account-switch-spinner' : operation.status === 'success' ? 'check' : 'error'}`;
  el('account-switch-dialog').dataset.status = operation.status;
  el('account-switch-result').textContent = running ? operation.logs.at(-1)?.message || 'Preparing account switch.' : operation.status === 'success' ? operation.notice || 'The default native sign-in has changed.' : operation.outcome === 'restored' ? 'Your previous sign-in was restored.' : operation.outcome === 'notChanged' ? 'The native sign-in was not changed.' : operation.outcome === 'switched' ? 'The sign-in changed. Refresh accounts to update the dashboard.' : operation.outcome === 'recoveryRequired' ? 'Restore failed. Sign in again in the native app.' : 'Check the native sign-in before retrying.';
  el('account-switch-error').hidden = !operation.error; el('account-switch-error').textContent = operation.error || '';
  const log = el('account-switch-log'), wasAtBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 28;
  log.replaceChildren();
  for (const entry of operation.logs) {
    const row = node('li'), at = node('time', new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })); at.dateTime = new Date(entry.at).toISOString(); row.dataset.level = entry.level;
    const glyph = node('span', undefined, `codicon codicon-${entry.level === 'success' ? 'check' : entry.level === 'error' ? 'error' : 'circle-small-filled'}`); glyph.setAttribute('aria-hidden', 'true'); row.append(at, glyph, node('span', entry.message)); log.append(row);
  }
  if (wasAtBottom) log.scrollTop = log.scrollHeight;
  el('account-switch-duration').textContent = operation.finishedAt ? `Finished in ${Math.max(0.1, (operation.finishedAt - operation.startedAt) / 1000).toFixed(1)}s` : 'You can hide this window while the switch continues.';
  el('account-switch-close').textContent = running ? 'Hide' : 'Close';
  // A chat-provider switch only reaches the editor extension after it restarts.
  el('account-switch-reload').hidden = !(operation.status === 'success' && operation.provider && isChatAccount(operation.provider));
  if (operation.id !== observedSwitchId) { observedSwitchId = operation.id; if (running) showSwitchDialog(); }
}
const svgNode = <K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>) => {
  const value = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [key, item] of Object.entries(attributes)) value.setAttribute(key, String(item)); return value;
};
const percent = (value: number) => `${number(Math.round(value * 10) / 10)}%`;
const burnTime = (at: number, long: boolean) => new Date(at).toLocaleString(undefined, long ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
function renderQuotaPace() {
  const root = el('quota-pace'); root.replaceChildren(); let evenPace = false, projected = false;
  for (const provider of ['Codex', 'Claude', 'Antigravity'] as const) if (accountInScope(provider)) for (const tick of quotaTicks(provider, dashboardAccountStatus(provider))) {
    const burn = quotaBurnDown(state?.quotaTicks ?? [], tick), pace = quotaPace(state?.quotaTicks ?? [], tick), measured = quotaWindowDuration(tick.label) !== undefined;
    // The cycle average needs a known window start; the last observed hour is the fallback.
    const rate = burn.percentPerHour ?? pace.percentPerHour, exhaustsAt = rate && rate > 0 ? tick.at + burn.remaining / rate * 3600000 : undefined;
    // Extrapolating the first tenth of a cycle overreacts to a single burst, so it informs without warning.
    const early = measured && tick.at - burn.start < (burn.end - burn.start) / 10;
    const beforeReset = !early && exhaustsAt !== undefined && exhaustsAt < burn.end, atReset = rate === undefined ? undefined : Math.max(0, burn.remaining - Math.max(0, rate) * (burn.end - tick.at) / 3600000);
    const long = burn.end - burn.start > 36 * 3600000, span = Math.max(1, burn.end - burn.start), name = providerLabel(provider);
    const x = (at: number) => Math.min(1000, Math.max(0, (at - burn.start) / span * 1000)), y = (remaining: number) => 100 - remaining;
    const item = node('article', undefined, 'quota-pace-card'); item.dataset.provider = provider; item.dataset.low = String(beforeReset);
    const heading = node('div', undefined, 'quota-pace-heading'); heading.append(providerIcon(provider), quotaWindowLabel(`${name} · ${tick.label}`), node('strong', `${percent(burn.remaining)} left`)); item.append(heading);
    const verdict = node('p', undefined, 'burn-verdict'), icon = node('span', undefined, 'codicon'); icon.setAttribute('aria-hidden', 'true');
    verdict.dataset.state = rate === undefined || early ? 'pending' : beforeReset ? 'over' : 'ok';
    icon.classList.add(rate === undefined ? 'codicon-history' : early ? 'codicon-info' : beforeReset ? 'codicon-warning' : 'codicon-pass');
    verdict.append(icon, node('span', rate === undefined ? 'Collecting quota samples' : early ? `Early in cycle${exhaustsAt && exhaustsAt < burn.end ? ` · this pace runs out ≈ ${burnTime(exhaustsAt, long)}` : ''}` : beforeReset ? `Runs out ≈ ${burnTime(exhaustsAt!, long)} · before reset` : rate <= 0 ? 'No quota increase observed' : `On track · ≈ ${percent(atReset!)} left at reset`));
    const facts = [burn.idealRemaining === undefined ? '' : `Even pace ${percent(burn.idealRemaining)} left`, burn.percentPerHour === undefined ? '' : `Cycle ${percent(burn.percentPerHour)} / hour`,
      pace.percentPerHour === undefined ? '' : `Last hour ${percent(pace.percentPerHour)} / hour`].filter(Boolean);
    // The verdict already follows the cycle's average, so the figure beside it is the current speed, as in Accounts.
    if (pace.percentPerHour !== undefined) verdict.append(node('span', `${percent(pace.percentPerHour)} / hour`, 'muted burn-rate'));
    verdict.title = [...facts, 'Measured change in API quota. Includes usage outside this conversation and on other devices.'].join('\n'); item.append(verdict);
    const plot = node('div', undefined, 'burn-plot'); plot.setAttribute('role', 'img');
    plot.setAttribute('aria-label', `${name} ${tick.label} burn-down: ${percent(burn.remaining)} left${burn.idealRemaining === undefined ? '' : `, even pace ${percent(burn.idealRemaining)}`}. ${verdict.textContent}`);
    const svg = svgNode('svg', { viewBox: '0 0 1000 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    for (const level of [100, 50]) svg.append(svgNode('line', { x1: 0, x2: 1000, y1: y(level), y2: y(level), class: 'burn-grid' }));
    svg.append(svgNode('line', { x1: 0, x2: 1000, y1: 100, y2: 100, class: 'burn-baseline' }));
    if (measured) svg.append(svgNode('line', { x1: 0, y1: 0, x2: 1000, y2: 100, class: 'burn-ideal' }));
    const first = burn.points[0]!, last = burn.points[burn.points.length - 1]!;
    if (burn.anchored) svg.append(svgNode('line', { x1: 0, y1: 0, x2: x(first.at), y2: y(first.remaining), class: 'burn-assumed' }));
    svg.append(svgNode('polyline', { points: burn.points.map(point => `${x(point.at)},${y(point.remaining)}`).join(' '), class: 'burn-actual' }));
    if (rate && rate > 0) {
      const until = Math.min(exhaustsAt!, burn.end);
      svg.append(svgNode('line', { x1: x(last.at), y1: y(last.remaining), x2: x(until), y2: y(Math.max(0, last.remaining - rate * (until - last.at) / 3600000)), class: 'burn-projection' }));
    }
    const dot = node('span', undefined, 'burn-dot'); dot.style.left = `${x(last.at) / 10}%`; dot.style.top = `${y(last.remaining)}%`;
    const scale = node('span', '100%', 'burn-scale'), cross = node('span', undefined, 'burn-crosshair'), tip = node('span', undefined, 'burn-tooltip'); cross.hidden = tip.hidden = true;
    plot.append(svg, scale, dot, cross, tip);
    plot.onpointermove = event => {
      const box = plot.getBoundingClientRect(), at = burn.start + (event.clientX - box.left) / Math.max(1, box.width) * span;
      const nearest = burn.points.reduce((best, point) => Math.abs(point.at - at) < Math.abs(best.at - at) ? point : best), left = x(nearest.at) / 10;
      tip.replaceChildren(node('strong', burnTime(nearest.at, long)), node('span', `${percent(nearest.remaining)} left`), ...(measured ? [node('span', `Even pace ${percent(100 - (nearest.at - burn.start) / span * 100)}`, 'muted')] : []));
      cross.style.left = tip.style.left = `${left}%`; tip.dataset.side = left > 55 ? 'left' : 'right'; cross.hidden = tip.hidden = false;
    };
    plot.onpointerleave = () => { cross.hidden = tip.hidden = true; };
    const axis = node('div', undefined, 'burn-axis-labels'); axis.append(node('span', measured ? burnTime(burn.start, long) : `Since ${burnTime(burn.start, long)}`), node('span', `Reset ${burnTime(burn.end, long)}`));
    item.append(plot, axis);
    evenPace ||= measured; projected ||= !!rate && rate > 0;
    if (burn.stale) item.append(node('small', 'Quota sample is older than 5 minutes', 'muted'));
    root.append(item);
  }
  // Every card draws the same lines, so one key above them names each line once.
  const legend = el('burn-legend'), shown = [['Remaining', 'burn-actual', !!root.children.length], ['Even pace', 'burn-ideal', evenPace], ['Projection', 'burn-projection', projected]] as const;
  legend.replaceChildren(...shown.filter(([, , visible]) => visible).map(([label, style]) => {
    const key = node('span'), sample = svgNode('svg', { viewBox: '0 0 24 8' });
    sample.append(svgNode('line', { x1: 1, y1: 4, x2: 23, y2: 4, class: style })); key.append(sample, document.createTextNode(label)); return key;
  }));
  if (!root.children.length) root.append(node('p', 'Refresh account quota to start measuring.', 'empty'));
}
function usageFilters(): UsageFilters {
  return { ...localRange(), provider: el<HTMLSelectElement>('filter-provider').value as ConversationProvider || undefined, accountId: el<HTMLSelectElement>('filter-account').value || undefined, model: el<HTMLSelectElement>('filter-model').value || undefined, grouping: usageGrouping() };
}
/**
 * Quota windows whose tokens-per-1% can fairly turn these days' tokens into a quota percentage: the days belong to
 * one matched account, or the trend is a Device one and no other known account used them.
 */
function usableQuotaTrends(provider: UsageProvider, days: UsageDay[], filters: UsageFilters): QuotaTrend[] {
  const accountStatus = dashboardAccountStatus(provider), identity = usageAccount(provider, accountStatus?.account);
  const scoped = { ...filters, provider }, accounts = usageBreakdown(days, scoped).accounts;
  const matched = accounts.length === 1 && accounts[0]?.account?.id === identity?.id && !!identity;
  const otherKnownAccount = accounts.some(row => row.account && row.account.id !== identity?.id);
  const uncertain = usageBreakdown(days.filter(row => !!row.accountSource), scoped).totals.total > 0;
  return quotaTrends(provider, accountStatus, mergeQuotaObservations(state?.quotaHistory ?? [], scopedQuotaObservations(provider, accountStatus)))
    .filter(trend => !!trend.tokensPerPercent && ((matched && !uncertain) || (trend.source === 'Device' && !otherKnownAccount)));
}
function conversationRowContent(provider: UsageProvider, name: string, project?: string, badge?: HTMLElement) {
  const icon = providerIcon(provider);
  icon.className = provider === 'Antigravity' ? 'native-provider-icon status-bar-glyph' : 'native-provider-icon';
  const copy = node('span', undefined, 'storage-history-copy');
  const heading = node('span', undefined, 'native-row-heading');
  const title = node('strong', name);
  title.title = name;
  heading.append(title);
  if (badge) heading.append(badge);
  const projectLabel = project?.replace(/\\/g, '/').split('/').filter(Boolean).slice(-2).join('/');
  const providerLabel = provider === 'Claude' ? 'Claude Code' : provider;
  const meta = node('small', projectLabel ? `${providerLabel} · ${projectLabel}` : providerLabel);
  if (project) meta.title = project;
  copy.append(heading, meta);
  return [icon, copy];
}
function renderConversations(filters: UsageFilters) {
  const root = el('conversation-breakdown'), query = el<HTMLInputElement>('conversation-search').value.trim().toLowerCase();
  const rows = usageConversations().map(conversation => ({ conversation, result: usageBreakdown(conversation.days, filters), title: state?.conversationTitles?.[conversation.key] || `${conversation.provider} · ${conversation.id === 'unknown' ? 'Unknown conversation' : conversation.id.slice(0, 8)}` }))
    .filter(row => row.result.totals.total > 0 && (!query || `${row.title} ${row.conversation.id} ${row.conversation.project || ''}`.toLowerCase().includes(query)))
    .sort((a, b) => b.result.totals.total - a.result.totals.total);
  table(root, ['Conversation', 'Tokens', 'Requests', 'API USD', 'Last activity'], rows.slice(0, conversationLimit).map(row => [row.title, row.result.totals.total, row.result.totals.requests, costLabel(row.result.cost), new Date(row.conversation.lastAt).toLocaleDateString()]));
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
  assign.disabled = conversation.id === 'unknown' || !!state?.attributionBusy;
  assign.hidden = conversation.provider === 'Antigravity';
  assign.onclick = () => { if (conversation.provider !== 'Antigravity') openAttribution(conversation.provider, conversation.id); };
  el('conversation-totals').replaceChildren(metric('Tokens', t.total, requests(t.requests)), metric('Input', t.input, t.cacheRead ? `${compact(t.cacheRead)} from cache` : ''), metric('Output', t.output, t.reasoning ? `${compact(t.reasoning)} reasoning` : ''), costMetric('API equivalent', result.cost));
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
  table(el('conversation-models'), ['Model', 'Input', 'Output', 'Cache read', 'Tokens', 'API USD'], result.models.map(row => [row.model, row.totals.input, row.totals.output, row.totals.cacheRead, row.totals.total, costLabel(row.cost)]));
  table(el('conversation-days'), ['Period', 'Tokens', 'Requests', 'API USD'], result.periods.map(row => [row.key, row.totals.total, row.totals.requests, costLabel(row.cost)]));
}
function renderQuotaEstimates() {
  const root = el('quota-estimates'); root.replaceChildren();
  if (state?.quotaHistoryError) root.append(node('p', state.quotaHistoryError, 'quota-history-error'));
  const hasAntigravity = !!state?.desktopAccounts?.Antigravity || !!(state?.managedAccounts ?? []).some(profile => profile.provider === 'Antigravity') || usageDays().some(row => row.provider === 'Antigravity');
  for (const provider of (hasAntigravity ? ['Codex', 'Claude', 'Antigravity'] : ['Codex', 'Claude']) as UsageProvider[]) {
    if (!accountInScope(provider) || missingAntigravity(provider)) continue;
    const item = node('article', undefined, 'quota-estimate-provider account-card');
    const status = dashboardAccountStatus(provider), active = currentAccountActive(provider, status?.account);
    item.dataset.active = String(active);
    item.append(renderAccountHeading(provider, status?.account, undefined, active ? { text: 'Active', state: 'active' } : undefined, status?.status === 'error' ? 'Account unavailable' : 'Account not loaded'));
    const identity = usageAccount(provider, status?.account);
    const windows = node('div', undefined, 'quota-estimate-windows'); item.append(windows);
    const liveStatus = provider === 'Antigravity' ? state?.desktopAccounts?.Antigravity : state?.accounts?.[provider];
    if (!state || (state.status === 'loading' && !state.data && !state.quotaHistory?.length && !state.quotaBaselines?.length && !quotaMeters(provider, liveStatus).length)) { const loading = node('div'); loadingRows(loading, 2); item.append(loading); root.append(item); continue; }
    const account = dashboardAccountStatus(provider), cycleStarts = currentQuotaCycleStarts(provider, account);
    const estimates = quotaEstimates(provider, account, state.data, Date.now(), 'Account', cycleStarts);
    const meters = quotaMeters(provider, account, Date.now(), cycleStarts);
    const observed = observeQuotaMeters(state.quotaBaselines ?? [], meters);
    // Render a valid paired sample immediately, even while the host persists it.
    const history = mergeQuotaObservations(state.quotaHistory ?? [], [...scopedQuotaObservations(provider, account), ...observed.observations]);
    let localTrend = false;
    for (const trend of quotaTrends(provider, account, history)) {
      const estimate = estimates.find(row => row.label === trend.label)!;
      const meter = meters.find(row => row.label === trend.label);
      const baseline = meter && observed.baselines.find(row => sameQuotaCycle(row.start, meter));
      const tokenDelta = baseline ? meter!.totalTokens - baseline.start.totalTokens : 0;
      const quotaDelta = baseline ? meter!.usedPercent - baseline.start.usedPercent : 0;
      const waiting = baseline ? tokenDelta > 0 && quotaDelta <= 0 ? 'Waiting for quota to increase' : quotaDelta > 0 && tokenDelta <= 0 ? 'Waiting for API tokens to update' : 'Waiting for new usage'
        : meter ? 'API baseline saved · Waiting for new usage' : estimate.reason === 'No tokens attributed to this account in this window' ? 'No tokens recorded this cycle' : estimate.reason;
      const row = node('div', undefined, 'quota-estimate-row'), label = node('div', undefined, 'quota-estimate-label');
      label.append(estimate.label === '5h' ? node('strong', '5-hour') : quotaWindowLabel(estimate.label, 'strong'), node('span', estimate.usedPercent === undefined ? '—' : `${estimate.usedPercent}% used`, 'muted')); row.append(label);
      if (trend.tokensPerPercent === undefined) {
        const pending = node('p', waiting, 'muted');
        if (baseline) pending.title = `API baseline saved · ${number(tokenDelta)} new tokens · ${number(quotaDelta)} quota percentage points`;
        row.append(pending);
      }
      else {
        // Three figures side by side: the rate, the full-cycle estimate and what is left. Earlier cycles open below.
        const stats = node('div', undefined, 'quota-stats'), rateStat = node('div', undefined, 'quota-stat'), capacityStat = node('div', undefined, 'quota-stat'), leftStat = node('div', undefined, 'quota-stat');
        const amount = node('strong', `≈ ${compact(trend.tokensPerPercent)}`, 'quota-estimate-value'); amount.title = `${number(Math.round(trend.tokensPerPercent))} tokens per percentage point`;
        const source = node('p', `${trend.source === 'Device' ? 'Device estimate' : trend.source} · ${trend.observations.length} ${trend.observations.length === 1 ? 'cycle' : 'cycles'}`, 'muted quota-estimate-source');
        source.title = trend.source === 'API' ? 'API counters · token increase ÷ quota percentage-point increase' : trend.source === 'Device'
          ? 'Local history includes unknown, inferred and user-confirmed sessions. Other accounts with native turn evidence are excluded; usage on other devices is not recorded.' : 'Local · account-matched native turn history';
        rateStat.append(node('span', 'Tokens per 1%', 'quota-stat-label'), amount, source);
        const currentReset = findQuotaWindow(account?.quota?.windows, trend.label)?.resetsAt;
        const cycleStart = identity && cycleStarts?.find(start => quotaCycleScope(start) === quotaCycleScope({ provider, accountId: identity.id, plan: account?.account?.plan ?? '', label: trend.label }));
        const allCycles = quotaCycles(trend.observations, Date.now(), currentReset, cycleStart?.from);
        const latestApi = trend.source === 'API' && meter ? trend.observations.find(sample => sameQuotaCycle(sample, meter) && (!baseline || sample.from >= baseline.start.to)) : undefined;
        const current = trend.source === 'API' ? latestApi : allCycles.find(sample => sample.active);
        const cycleRate = current ? current.observedTokens / current.usedPercent : trend.tokensPerPercent;
        const capacity = node('div', undefined, 'quota-cycle-capacity');
        capacity.dataset.basis = current ? 'current' : 'history';
        capacity.append(node('span', 'Full cycle', 'quota-stat-label'), node('strong', `≈ ${compact(cycleRate * 100)}`),
          node('small', current ? 'At this cycle’s rate' : 'At the average rate', 'muted'));
        capacity.title = `${number(Math.round(cycleRate * 100))} estimated tokens for 100% quota · ${number(cycleRate)} tokens / 1% × 100`;
        capacityStat.append(capacity);
        if (trend.changePercent !== undefined) {
          const change = Math.round(trend.changePercent * 10) / 10;
          const direction = change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
          const comparison = node('span', `${change > 0 ? '+' : ''}${change}% vs earlier`, 'quota-trend-change');
          comparison.dataset.direction = direction;
          comparison.title = `Compared with ${number(Math.round(trend.baselineTokensPerPercent!))} tokens / 1% in earlier cycles`;
          source.append(' · ', comparison);
        }
        leftStat.append(node('span', 'Left in this cycle', 'quota-stat-label'));
        if (trend.source === 'API') {
          if (latestApi) {
            const rate = latestApi.observedTokens / latestApi.usedPercent;
            leftStat.append(node('strong', `≈ ${compact(rate * (100 - meter!.usedPercent))}`));
          } else leftStat.append(node('p', waiting, 'muted'));
        } else {
          const detail = current ? node('strong', `≈ ${compact(current.observedTokens / current.usedPercent * Math.max(0, 100 - (current.startUsedPercent ?? 0) - current.usedPercent))}`) : node('p', 'Waiting for current cycle usage', 'muted');
          if (current) detail.title = `${number(current.observedTokens)} tokens from ${new Date(current.from).toLocaleString()} to ${new Date(current.to).toLocaleString()}`;
          leftStat.append(detail);
        }
        stats.append(rateStat, capacityStat, leftStat);
        // The chart and its table answer "how did earlier cycles go", so they stay closed until asked for and keep their state across refreshes.
        const scope = JSON.stringify([provider, identity?.id, account?.account?.plan, trend.label, trend.source]);
        const history = node('details', undefined, 'usage-details quota-history'); history.open = openQuotaHistories.has(scope);
        history.ontoggle = () => { if (history.open) openQuotaHistories.add(scope); else openQuotaHistories.delete(scope); };
        history.append(node('summary', 'Cycle history'), quotaCycleCharts(allCycles, trend.tokensPerPercent, scope));
        row.append(stats, history);
        const details = node('div', undefined, 'quota-trend-history');
        const calculation = node('details', undefined, 'usage-details quota-calculation');
        calculation.append(node('summary', 'Calculation details'));
        const totalTokens = trend.observations.reduce((sum, sample) => sum + sample.observedTokens, 0);
        const totalQuota = trend.observations.reduce((sum, sample) => sum + sample.usedPercent, 0);
        calculation.append(node('p', `${number(totalTokens)} recorded tokens ÷ ${number(totalQuota)} quota percentage points = ≈ ${number(Math.round(trend.tokensPerPercent))} tokens / 1% across ${trend.observations.length} cycles.`));
        calculation.append(node('p', trend.source === 'API'
          ? 'Recorded tokens are the API counter increase between the two quota readings. If recording began below 100% remaining, earlier usage is unknown. Older records may have no saved starting percentage.'
          : `Recorded tokens are the ${trend.source === 'Device' ? 'device' : 'account-matched local'} history after the last observed full-quota reading. Without a 100% reading, only usage after the first recorded sample is included and the cycle is partial.`));
        calculation.append(node('p', 'Full quota = recorded tokens ÷ quota used × 100. This is an extrapolation; model mix, cached tokens and usage on other devices can change the ratio.'));
        details.append(calculation);
        if (trend.observations.length > 30) details.title = 'The chart shows up to the latest 30 cycles; the average includes all recorded cycles.';
        history.append(details);
      }
      windows.append(row);
      if (trend.source !== 'API' && trend.tokensPerPercent !== undefined) localTrend = true;
    }
    if (localTrend) item.append(localQuotaWarning());
    root.append(item);
  }
  dropdowns.sync();
}
/** Quota counts every device using the account; local history only this one. */
const LOCAL_QUOTA_WARNING = 'Assumes this account is used only on this device; other use makes these read too low.';
function localQuotaWarning() {
  const warning = node('p', undefined, 'quota-local-warning');
  warning.append(node('span', undefined, 'codicon codicon-warning'), node('span', LOCAL_QUOTA_WARNING));
  warning.querySelector('.codicon')!.setAttribute('aria-hidden', 'true');
  return warning;
}
/** Tokens and what they would cost, once per kind of token, so the two never have to be matched up across panels. */
function renderTotals(t: TokenTotals, cost: ApiCost) {
  const part = (label: string, tokens: number, usd: number, note = '') => {
    const item = metric(label, tokens, [money(usd), note].filter(Boolean).join(' · ')); item.querySelector('small')!.title = `${usd.toFixed(6)} USD`; return item;
  };
  el('totals').replaceChildren(metric('Total tokens', t.total, requests(t.requests)), costMetric('API equivalent', cost),
    part('Uncached input', Math.max(0, t.input - t.cacheRead - t.cacheWrite), cost.inputUsd),
    part('Cache read', t.cacheRead, cost.cacheReadUsd, t.input ? `${Math.round(t.cacheRead / t.input * 100)}% of input` : ''),
    ...(t.cacheWrite ? [part('Cache write', t.cacheWrite, cost.cacheWriteUsd)] : []),
    part('Output', t.output, cost.outputUsd, t.reasoning ? `${compact(t.reasoning)} reasoning` : ''));
}
type UsageResult = ReturnType<typeof usageBreakdown>;
type ModelRow = UsageResult['models'][number];
/** Colors follow the model across filters; models beyond the palette share Other. */
const modelSlot = (key: string) => modelSlots.get(key) ?? -1;
const modelColor = (key: string) => modelSlot(key) >= 0 ? `var(--model-${modelSlot(key) + 1})` : 'var(--model-other)';
const slotOrder = (key: string) => modelSlot(key) < 0 ? Number.MAX_SAFE_INTEGER : modelSlot(key);
const bySlot = (a: ModelRow, b: ModelRow) => slotOrder(a.key) - slotOrder(b.key) || b.totals.total - a.totals.total;
const providerName = (provider: UsageProvider) => provider === 'Claude' ? 'Claude Code' : provider === 'Antigravity' ? 'Gemini' : provider;
const modelLines = (models: ModelRow[]) => models.map(row => `${row.model} (${providerName(row.provider)}): ${number(row.totals.total)}`).join('\n');
function modelStack(models: ModelRow[]) {
  const stack = node('div', undefined, 'chart-stack'), total = models.reduce((sum, row) => sum + row.totals.total, 0), segments = new Map<string, number>();
  for (const row of models.slice().sort(bySlot)) segments.set(modelColor(row.key), (segments.get(modelColor(row.key)) ?? 0) + row.totals.total);
  // Flex columns stack top-down; the first stable slot sits on the baseline.
  for (const [color, value] of [...segments].reverse()) { const segment = node('div', undefined, 'chart-segment'); segment.style.background = color; segment.style.height = `${total ? value / total * 100 : 0}%`; stack.append(segment); }
  return stack;
}
function swatch(key: string) { const value = node('i', undefined, 'model-swatch'); value.style.background = modelColor(key); value.setAttribute('aria-hidden', 'true'); return value; }
/** One period has no timeline to draw, so its models become labelled bars instead of a lone column. */
function modelBars(models: ModelRow[], total: number) {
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
function renderModelLegend(models: ModelRow[], total: number) {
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
type QuotaRates = Map<UsageProvider, QuotaTrend[]>;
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
function renderPeriods(periods: UsageResult['periods'], rates: QuotaRates, window: QuotaCycleWindow | undefined) {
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
/** Every hour or day of a cycle, including those without usage, so the chart keeps its time scale. */
function cyclePeriods(periods: ReturnType<typeof usageBreakdown>['periods'], window: NonNullable<UsageDashboardState['usageWindow']>) {
  const step = window.bucket === 'hour' ? 3600000 : 86400000, end = Math.min(window.to, Date.now()), keys: string[] = [];
  const key = (at: number) => window.bucket === 'hour' ? `${localDay(at)} ${String(new Date(at).getHours()).padStart(2, '0')}:00` : localDay(at);
  for (let at = window.from; at < end; at += step) if (!keys.includes(key(at))) keys.push(key(at));
  if (end > window.from && !keys.includes(key(end - 1))) keys.push(key(end - 1));
  const byKey = new Map(periods.map(row => [row.key, row]));
  return keys.map(at => byKey.get(at) ?? { key: at, totals: emptyTotals(), cost: emptyApiCost(), Codex: 0, Claude: 0, Antigravity: 0, models: [] });
}
const captionDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
/** The dates behind Week, Month and the other presets; All time and quota cycles have none to add. */
function rangeCaption({ from, to }: { from?: string; to?: string }) {
  const date = (day: string) => new Date(`${day}T12:00:00`);
  if (from && to) return from > to ? '' : captionDate.formatRange(date(from), date(to));
  return from ? `From ${captionDate.format(date(from))}` : to ? `Until ${captionDate.format(date(to))}` : '';
}
function renderUsage() {
  renderRangeChips();
  if (!state || (state.status === 'loading' && !state.data)) {
    const range = dateRange(); renderApiActivity({ ...range, grouping: usageGrouping() }); renderLoading(); renderCycleBar(); dropdowns.sync(); return;
  }
  // A cycle follows one account, so the account and its provider become the filters.
  const window = cycleWindow(), target = window ? cycleAccount() : undefined;
  if (target) el<HTMLSelectElement>('filter-provider').value = target.provider;
  el<HTMLSelectElement>('filter-group').disabled = !!window;
  // A specific account already implies its provider, so a pinned account ignores the Provider filter.
  const pickedAccount = el<HTMLSelectElement>('filter-account').value, accountPinned = !!pickedAccount && pickedAccount !== UNKNOWN_ACCOUNT;
  const provider = (accountPinned && !window ? '' : el<HTMLSelectElement>('filter-provider').value) as ConversationProvider | '', modelSelect = el<HTMLSelectElement>('filter-model');
  const accountSelect = el<HTMLSelectElement>('filter-account'), previousAccount = accountSelect.value;
  const accounts = new Map<string, AccountChoice>();
  const choice = (account: UsageAccount, label?: string): AccountChoice => ({
    provider: account.provider, title: label ?? account.email,
    info: account.organization || account.nativeAccountId || (!label || label === account.email ? account.method : account.email),
    sortLabel: `${label === undefined ? '' : `${label} · `}${usageAccountLabel(account)} · ${account.provider}`,
  });
  for (const row of state.data?.days ?? []) {
    const id = row.account?.id ?? UNKNOWN_ACCOUNT;
    accounts.set(id, row.account ? choice(row.account) : { title: 'Unknown account', info: 'Unattributed history', sortLabel: 'Unknown account' });
  }
  for (const agent of ['Codex', 'Claude'] as const) {
    const account = usageAccount(agent, state.accounts?.[agent]?.account);
    if (account) accounts.set(account.id, choice(account));
  }
  const agyCurrent = usageAccount('Antigravity', state.desktopAccounts?.Antigravity?.account);
  if (agyCurrent) accounts.set(agyCurrent.id, choice(agyCurrent));
  for (const profile of state.managedAccounts ?? []) if (isChatAccount(profile.provider) || profile.provider === 'Antigravity') {
    const account = usageAccount(profile.provider as UsageProvider, profile.status?.account || profile.identity);
    if (account) accounts.set(account.id, choice(account, profile.label));
  }
  const accountOptions = [...accounts].sort((a, b) => a[1].sortLabel.localeCompare(b[1].sortLabel));
  const usedProviders = new Set((state.data?.days ?? []).map(row => row.provider)), unknownProviders = new Set((state.data?.days ?? []).filter(row => !row.account).map(row => row.provider));
  const nextAccountSignature = JSON.stringify([accountOptions, [...usedProviders].sort(), [...unknownProviders].sort()]);
  if (accountSignature !== nextAccountSignature) {
    accountSignature = nextAccountSignature;
    accountSelect.replaceChildren(accountOption(''), ...accountOptions.map(([id, details]) => accountOption(id, details)));
    accountSelect.value = accounts.has(previousAccount) ? previousAccount : '';
    renderScopeOptions(accountOptions, usedProviders, unknownProviders);
  }
  if (target && accounts.has(target.id)) accountSelect.value = target.id;
  const accountId = accountSelect.value;
  syncScope();
  const scopedRows = state.data?.days.filter(row => (!provider || row.provider === provider) && (!accountId || (row.account?.id ?? UNKNOWN_ACCOUNT) === accountId)) ?? [];
  const modelsByProvider = new Map<UsageProvider, Set<string>>();
  for (const row of scopedRows) {
    const set = modelsByProvider.get(row.provider) ?? new Set<string>();
    set.add(row.model); modelsByProvider.set(row.provider, set);
  }
  const models = [...new Set(scopedRows.map(row => row.model))].sort();
  const groupedModels = (['Codex', 'Claude', 'Antigravity'] as const)
    .map(p => [p, [...(modelsByProvider.get(p) ?? [])].sort()] as const)
    .filter(([, list]) => list.length > 0);
  const signature = JSON.stringify(groupedModels);
  if (modelSignature !== signature) {
    modelSignature = signature; const previous = modelSelect.value;
    const all = node('option', 'All models'); all.value = '';
    const nodes: Array<HTMLOptionElement | HTMLOptGroupElement> = [all];
    const makeModelOption = (model: string, p: UsageProvider) => {
      const option = node('option', model); option.value = model; option.dataset.icon = p.toLowerCase();
      if (p === 'Antigravity') option.dataset.glyph = String.fromCodePoint(PROVIDER_GLYPHS.gemini);
      else option.dataset.iconSrc = document.body.dataset[`${p.toLowerCase()}Icon`] ?? '';
      return option;
    };
    if (groupedModels.length > 1) {
      for (const [p, list] of groupedModels) {
        const group = document.createElement('optgroup'); group.label = providerLabel(p);
        group.append(...list.map(model => makeModelOption(model, p)));
        nodes.push(group);
      }
    } else if (groupedModels.length === 1) {
      const [p, list] = groupedModels[0]!;
      nodes.push(...list.map(model => makeModelOption(model, p)));
    }
    modelSelect.replaceChildren(...nodes);
    modelSelect.value = models.includes(previous) ? previous : '';
  }
  dropdowns.sync();
  const range = localRange(), filters: UsageFilters = { ...range, provider: provider || undefined, accountId: accountId || undefined, model: modelSelect.value || undefined, grouping: usageGrouping() };
  renderApiActivity({ ...filters, ...dateRange() });
  renderCycleBar();
  const { cycle } = selectedCycle(), cycleData = cycleUsage();
  requestCycleUsage(cycle);
  const rangeSelect = el<HTMLSelectElement>('filter-range');
  el('selection-caption').textContent = window ? '' : rangeCaption(range);
  const invalidRange = !!range.from && !!range.to && range.from > range.to;
  el('dashboard-error').hidden = !state.error && !invalidRange;
  el('dashboard-error').textContent = invalidRange ? 'Choose an end date on or after the start date.' : state.error ?? '';
  // The host replies with this cycle's usage; keep the previous view's numbers out meanwhile.
  if (cycle && !cycleData) { renderLoading(); renderAccountGroups(filters); return; }
  const result = usageBreakdown(usageDays(), filters), t = result.totals;
  renderSummary(filters, result);
  renderTotals(t, result.cost);
  modelSlots = modelColorSlots(state.data?.days ?? []);
  const chart = el('usage-chart'); chart.replaceChildren();
  const periods = cycleData ? cyclePeriods(result.periods, cycleData) : result.periods.slice(-30), single = !cycleData && periods.length === 1; chart.dataset.single = String(single);
  const hasAntigravityUsage = !!state.desktopAccounts?.Antigravity || filters.provider === 'Antigravity' || (state.data?.days ?? []).some(row => row.provider === 'Antigravity');
  const activeProviders: UsageProvider[] = hasAntigravityUsage ? ['Codex', 'Claude', 'Antigravity'] : ['Codex', 'Claude'];
  const max = Math.max(1, ...periods.map(row => row.totals.total));
  el('chart-max').textContent = compact(max); el('chart-mid').textContent = compact(max / 2);
  el('activity-title').textContent = rangeSelect.value === 'today' ? "Today's usage" : cycleData ? 'Cycle activity' : 'Token activity';
  if (!periods.length) chart.append(node('p', state.status === 'loading' ? 'Reading local usage history…' : 'No recorded usage for this selection.', 'empty'));
  if (single) chart.append(...modelBars(result.models, t.total)); else periods.forEach((row, index) => {
    const column = node('div', undefined, 'chart-column'); column.title = `${row.key} · ${number(row.totals.total)} tokens\n${modelLines(row.models)}`;
    column.setAttribute('role', 'img'); column.setAttribute('aria-label', column.title);
    const stack = modelStack(row.models); stack.style.height = `${row.totals.total / max * 100}%`;
    column.append(stack);
    if (index === 0 || index === periods.length - 1 || index % Math.max(1, Math.ceil(periods.length / 5)) === 0) column.append(node('span', cycleData?.bucket === 'hour' ? row.key.slice(11) : filters.grouping === 'month' ? row.key : row.key.slice(5), 'chart-date'));
    chart.append(column);
  });
  el('chart-caption').textContent = single || !periods.length ? '' : cycleData ? `By ${cycleData.bucket}` : result.periods.length > 30 ? `Latest 30 of ${result.periods.length} ${filters.grouping}s` : `${result.periods.length} ${filters.grouping}s`;
  // A single period already names every model beside its bar.
  if (single) el('chart-legend').replaceChildren(); else renderModelLegend(result.models, t.total);
  // One provider's share is the total above, so the split appears only when there is one.
  const providersRoot = el('provider-breakdown'), split = result.providers.filter(row => row.totals.total > 0); providersRoot.replaceChildren();
  // Model bars that map one to one onto providers already say the same thing.
  if (split.length > 1 && !(single && result.models.length === split.length)) for (const provider of activeProviders) {
    const usage = split.find(row => row.key === provider); if (!usage) continue;
    const row = node('div', undefined, 'provider-row'); row.dataset.provider = provider; row.title = `${number(usage.totals.total)} tokens · ${requests(usage.totals.requests)}`;
    row.append(providerIcon(provider), node('span', providerLabel(provider)), node('strong', compact(usage.totals.total)), node('span', `${Math.round(usage.totals.total / t.total * 100)}% · ${costLabel(usage.cost)}`, 'muted')); providersRoot.append(row);
  }
  const accountRoot = el('account-breakdown'), accountCacheWrites = result.accounts.some(row => row.totals.cacheWrite > 0);
  table(accountRoot, ['Account', 'Total', 'Input', 'Output', 'Cache read', ...(accountCacheWrites ? ['Cache write'] : []), 'Requests', 'API USD', 'Attribution'], result.accounts.map(row => [usageAccountLabel(row.account), row.totals.total, row.totals.input, row.totals.output, row.totals.cacheRead, ...(accountCacheWrites ? [row.totals.cacheWrite] : []), row.totals.requests, costLabel(row.cost), attributionCaption(usageDays(), { ...filters, provider: row.provider, accountId: row.account?.id ?? UNKNOWN_ACCOUNT }) || (row.account ? 'Native turn evidence' : 'Unknown')]));
  accountRoot.querySelectorAll('tr').forEach((line, index) => {
    line.lastElementChild!.className = 'muted'; if (!index) return;
    const row = result.accounts[index - 1]!, label = node('div', undefined, 'model-label'); label.append(providerIcon(row.provider), node('span', usageAccountLabel(row.account))); label.title = providerName(row.provider);
    line.cells[0]!.replaceChildren(label);
  });
  const periodsDescending = result.periods.slice().reverse();
  el('period-title').textContent = `${cycleData?.bucket === 'hour' ? 'Hourly' : { day: 'Daily', week: 'Weekly', month: 'Monthly' }[filters.grouping]} breakdown by model`;
  el('period-caption').textContent = !cycleData && filters.grouping === 'week' ? 'Weeks start Monday' : '';
  const quotaRates: QuotaRates = new Map();
  for (const provider of activeProviders) if (!filters.provider || filters.provider === provider) { const trends = usableQuotaTrends(provider, usageDays(), filters); if (trends.length) quotaRates.set(provider, trends); }
  renderPeriods(periodsDescending.slice(0, periodLimit), quotaRates, window);
  if (periodsDescending.length > periodLimit) {
    const more = node('button', `Show ${Math.min(60, periodsDescending.length - periodLimit)} more`, 'quiet'); more.onclick = () => { periodLimit += 60; renderUsage(); }; el('period-breakdown').append(more);
  }
  renderConversations(filters); renderAccountGroups(filters);
}
/** A plan's full file count: the host sends only the largest files of a big plan. */
const planFiles = (plan: { files: unknown[]; fileCount?: number }) => plan.fileCount ?? plan.files.length;
/** File list of a plan preview, noting when only the largest files are shown. */
function planFileList(list: HTMLElement, plan: { files: { relative: string; bytes: number }[]; fileCount?: number }) {
  list.replaceChildren();
  for (const file of plan.files) list.append(node('li', `${file.relative} · ${fileSize(file.bytes)}`));
  const hidden = planFiles(plan) - plan.files.length;
  if (hidden > 0) list.append(node('li', `…and ${hidden.toLocaleString()} smaller files`, 'muted'));
}
const fileSize = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(2)} GB`;
function visibleHistory(storage: UsageDashboardState['storage']) {
  const project = el<HTMLSelectElement>('storage-project').value, kind = el<HTMLSelectElement>('storage-kind').value;
  return (storage?.histories ?? []).filter(group => (!project || group.projectId === project) && (!kind || group.kind === kind));
}
type QuickSelect = 'space' | 'week' | 'month';
type StoredHistoryRow = NonNullable<NonNullable<UsageDashboardState['storage']>['histories']>[number];
/** Presets replace the selection within the current filters. "Space" takes the largest histories that together free 80% of what the visible ones can. */
function quickSelection(groups: StoredHistoryRow[], preset: QuickSelect) {
  if (preset !== 'space') { const cutoff = Date.now() - (preset === 'week' ? 7 : 30) * 86_400_000; return groups.filter(group => group.updatedAt < cutoff); }
  const ranked = groups.filter(group => group.reclaimable > 0).sort((a, b) => b.reclaimable - a.reclaimable), goal = ranked.reduce((sum, group) => sum + group.reclaimable, 0) * 0.8;
  let freed = 0; return ranked.filter(group => { const take = freed < goal; freed += group.reclaimable; return take; });
}
function renderStorageHistories(storage: UsageDashboardState['storage']) {
  const projectFilter = el<HTMLSelectElement>('storage-project'), kindFilter = el<HTMLSelectElement>('storage-kind');
  // Deletion progress has its own renderer; don't rebuild the history list on every tick.
  const signature = JSON.stringify([storage && { ...storage, progress: undefined }, [...selectedHistory], projectFilter.value, kindFilter.value]);
  if (signature === historySignature) return;
  historySignature = signature;
  const busy = !storage || ['idle', 'loading', 'cleaning'].includes(storage.status), blocked = busy || !!storage?.cleanupBlocked || !!storage?.error;
  const locked = blocked || !!storage?.historyPlan;
  const groups = storage?.histories ?? [], project = projectFilter.value;
  if (storage?.histories) for (const id of selectedHistory) if (!groups.some(group => group.id === id)) selectedHistory.delete(id);
  projectFilter.replaceChildren(new Option('All projects', ''));
  for (const [id, name] of new Map(groups.map(group => [group.projectId, group.project]))) projectFilter.add(new Option(name, id));
  if ([...projectFilter.options].some(option => option.value === project)) projectFilter.value = project;
  const visible = visibleHistory(storage), selected = groups.filter(group => selectedHistory.has(group.id));
  const rangeRows = visible.map(group => ({ key: group.id, disabled: locked }));
  projectFilter.disabled = kindFilter.disabled = locked; el<HTMLSelectElement>('storage-quick-select').disabled = locked || !visible.length;
  dropdowns.sync();
  el<HTMLButtonElement>('storage-select-visible').disabled = locked || !visible.length;
  el<HTMLButtonElement>('storage-clear-selection').disabled = locked || !selected.length;
  el<HTMLButtonElement>('storage-history-preview').disabled = locked || !selected.length;
  el('storage-selection').textContent = selected.length ? `${selected.length} selected · ${historyCounts(selected)} · frees at least ${fileSize(selected.reduce((sum, group) => sum + group.reclaimable, 0))}` : 'No history selected';
  const list = el('storage-histories'); list.replaceChildren();
  if (busy && !storage?.histories) loadingRows(list, 3);
  else if (!visible.length) list.append(node('p', groups.length ? 'No restore history matches these filters.' : blocked ? 'Restore history could not be read. Refresh to try again.' : 'No saved restore history yet. New messages in AgentTandem create checkpoints.', 'storage-empty'));
  for (const group of visible) {
    const row = node('label', undefined, 'storage-history-row'), checkbox = node('input');
    checkbox.type = 'checkbox'; checkbox.checked = selectedHistory.has(group.id); checkbox.disabled = locked;
    checkbox.setAttribute('aria-label', `Select ${group.label} in ${group.project}`); checkbox.dataset.historyId = group.id;
    historyRange.bind(checkbox, row, group.id, rangeRows, selectedHistory, () => {
      const scroll = list.scrollTop;
      renderStorageHistories(state?.storage);
      list.scrollTop = scroll;
      [...list.querySelectorAll<HTMLInputElement>('input')].find(input => input.dataset.historyId === group.id)?.focus({ preventScroll: true });
    });
    const copy = node('span', undefined, 'storage-history-copy');
    const detail = group.kind === 'tracking' ? `${group.count ? `Baseline and ${plural(group.count, 'restore point')} · ` : ''}Deleting stops change tracking for this project · Last saved` : `${group.kind === 'undo' ? 'Restore backup' : `${group.count} message checkpoint${group.count === 1 ? '' : 's'}`} · Last saved`;
    copy.append(node('strong', group.label), node('small', group.project), node('small', `${detail} ${new Date(group.updatedAt).toLocaleString()}`));
    if (group.missingFiles) copy.append(node('small', `Incomplete history · ${plural(group.missingFiles, 'snapshot file')} missing`));
    const bytes = node('span', fileSize(group.reclaimable), 'storage-history-size'); bytes.append(node('small', `of ${fileSize(group.bytes)} referenced`));
    bytes.title = 'Space freed by deleting only this history. Data shared with other history or Review stays; deleting those together can free more.';
    row.append(checkbox, copy, bytes); list.append(row);
  }
  const preview = storage?.historyPlan;
  if (!preview || pendingDiscard?.token !== preview.token) pendingDiscard = undefined;
  el<HTMLButtonElement>('storage-history-delete').disabled = blocked || !preview || !!pendingDiscard || (!!preview.reviewScope && !planFiles(preview) && !preview.records.length);
  cancelHistory.disabled = busy;
  if (preview) {
    const kinds = preview.kinds, lost = kinds ? [kinds.includes('checkpoints') && 'every message checkpoint', kinds.includes('undo') && 'every restore backup'].filter((item): item is string => !!item) : [];
    const tracking = preview.histories.filter(group => group.kind === 'tracking').length;
    const stops = tracking ? `Change tracking stops in ${plural(tracking, 'project')}; turn it on again in Review to capture a new baseline. ` : '';
    el('storage-history-plan-heading').textContent = kinds ? `Clean up ${joinWords(kinds.map(kind => cleanKindLabels[kind].toLowerCase()))}` : 'Delete selected restore history';
    el('storage-history-delete-label').textContent = kinds ? 'Clean up' : 'Delete history';
    const filesSummary = `${fileSize(preview.bytes)} reclaimable · ${planFiles(preview).toLocaleString()} snapshot ${planFiles(preview) === 1 ? 'file' : 'files'}`;
    el('storage-history-plan-summary').textContent = kinds?.length === 1 && kinds.includes('unused')
      ? filesSummary : `${historyCounts(preview.histories)} · ${filesSummary}`;
    el('storage-history-impact').textContent = kinds
      ? `${lost.length ? `${capitalize(joinWords(lost))} will be permanently unavailable. ` : ''}${stops}${kinds.includes('unused') ? 'Unused snapshots are removed. ' : ''}Your code, chat messages${tracking ? ' and pending review stay' : ', pending review and tracking baselines stay'} as they are.`
      : `${preview.histories.some(group => group.count > 0) ? 'The selected checkpoints and restore backups will be permanently unavailable. ' : ''}${stops}Your code, chat messages and pending review stay as they are. Shared data still needed by Review or other checkpoints is kept.`;
    // Clearing pending review frees little and loses Revert, so it is an opt-in inside the "Clean all" preview.
    // A new preview takes as long as the first one; until it arrives, keep showing the choice just made.
    const discard = el<HTMLInputElement>('storage-history-discard-box'), kept = storage?.retainedReviews ?? [];
    el('storage-history-discard').hidden = preview.reviewScope !== 'all' && preview.reviewScope !== 'discard';
    discard.checked = pendingDiscard?.checked ?? preview.reviewScope === 'discard'; discard.disabled = busy || !!pendingDiscard;
    el('storage-history-discard-detail').textContent = pendingDiscard ? 'Updating preview…' : kept.length
      ? `${plural(kept.reduce((sum, review) => sum + review.files, 0), 'saved comparison')} in ${plural(kept.length, 'project')} · ${fileSize(kept.reduce((sum, review) => sum + review.bytes, 0))}. Agent changes waiting for review can then no longer be reverted. Your files are not changed.`
      : 'Nothing is waiting for review right now.';
    discard.onchange = () => { pendingDiscard = { token: preview.token, checked: discard.checked }; historySignature = ''; send('previewReviewCleanup', { scope: discard.checked ? 'discard' : 'all' }); renderStorageHistories(state?.storage); };
    if (preview.reviewScope) {
      const all = preview.reviewScope === 'all';
      el('storage-history-plan-heading').textContent = all ? 'Clean all review snapshots & tracking' : 'Clean accepted / unused review snapshots';
      el('storage-history-delete-label').textContent = all ? 'Clean all' : 'Clean accepted';
      el('storage-history-impact').textContent = all
        ? `All message checkpoints and restore backups will be permanently unavailable. ${stops}Unreferenced review snapshots are removed. Pending review and its revert Undo stay protected. Your code, chat messages and recorded demos are kept.`
        : 'Removes review snapshots no longer referenced after Accept or other review actions. Tracking baselines, pending review, checkpoints and Undo stay protected. Captures made in the last 10 minutes are kept. Your code, chat messages and recorded demos are kept.';
      if (preview.reviewScope === 'discard') {
        el('storage-history-plan-heading').textContent = 'Clear saved review data';
        el('storage-history-delete-label').textContent = 'Clear saved review data';
        el('storage-history-impact').textContent = 'Permanently removes saved comparisons and revert Undo for the projects below, plus all message checkpoints and restore backups. These changes can no longer be reverted from Review. Change tracking stops. Workspace files, chat messages and recorded demos are kept. Recent captures and data still referenced elsewhere are kept.';
      }
      if (preview.recentSnapshots) {
        const recent = preview.recentSnapshots;
        el('storage-history-impact').append(document.createTextNode(` The file copies required by ${plural(recent.count, 'recent snapshot')} stay protected for at least 10 minutes, including with Clean all. If unused, they can be removed by running cleanup again after ${new Date(recent.eligibleAt).toLocaleTimeString()}.`));
      }
    }
    const owners = el('storage-history-plan-groups'); owners.replaceChildren();
    for (const group of preview.histories) owners.append(node('li', `${group.project} · ${group.label} · ${group.kind === 'tracking' ? `stops tracking${group.count ? ` · ${plural(group.count, 'restore point')}` : ''}` : `${group.count} restore points`}`));
    for (const review of preview.discardedReviews ?? []) owners.append(node('li', `${review.project} · ${plural(review.files, 'saved comparison')} · ${plural(review.undo, 'revert Undo file')}`));
    const files = el('storage-history-plan-files'); planFileList(files, preview);
    if (!planFiles(preview)) files.append(node('li', preview.reviewScope && !preview.records.length
      ? 'Nothing to clean yet. Remaining snapshots are protected or less than 10 minutes old.'
      : 'These snapshots are shared with retained history or Review. Only the selected restore points will be removed.'));
  }
  setModalOpen(historyDialog, !!preview);
  historyPreviewToken = preview?.token;
  const result = el('storage-history-result'); result.replaceChildren();
  if (storage?.historyResult) {
    const r = storage.historyResult;
    result.append(doneCard(r.bytes));
    result.append(node('p', `Deleted ${r.checkpointsRemoved} restore points${r.trackingStopped ? ` · stopped change tracking in ${plural(r.trackingStopped, 'project')}` : ''} · ${fileSize(r.bytes)} freed${r.skipped ? ` · ${r.skipped} changed or newly protected files kept` : ''}.`));
    if (r.failures.length) { const failures = node('ul'); for (const failure of r.failures) failures.append(node('li', failure)); result.append(node('p', 'Some data could not be deleted:'), failures); }
  }
}
const storageProgressPhases = { checking: 'Checking references…', history: 'Updating restore history…', removing: 'Removing files…', refreshing: 'Refreshing storage totals…' } as const;
type StoragePrefix = 'storage-cleanup' | 'storage-history';
type StoragePhase = keyof typeof storageProgressPhases;
type StorageTick = NonNullable<NonNullable<UsageDashboardState['storage']>['progress']>;
const storageSteps: Record<StoragePrefix, StoragePhase[]> = { 'storage-cleanup': ['checking', 'removing', 'refreshing'], 'storage-history': ['checking', 'history', 'removing', 'refreshing'] };
const storageStepLabels: Record<StoragePhase, string> = { checking: 'Check references', history: 'Update history', removing: 'Remove files', refreshing: 'Refresh totals' };
const storageStepHints: Partial<Record<StoragePhase, string>> = {
  checking: 'Reading every saved snapshot so nothing still in use is deleted. With large projects this can take a minute.',
  history: 'Removing the chosen restore points and stopping change tracking where chosen.',
  refreshing: 'Measuring what is left.',
};
/** One deletion as the user sees it. Steps never move backwards: deletion checks references again after editing history. */
interface RemovalSample { at: number; done: number }
interface StorageRun { token: string; reached: number; phase: string; phaseAt: number; samples: RemovalSample[]; progress: StorageTick }
const storageRuns: Partial<Record<StoragePrefix, StorageRun>> = {};
/** The pending-review choice made in a "Clean all" preview whose replacement is still being prepared. */
let pendingDiscard: { token: string; checked: boolean } | undefined;
let storageTicker: ReturnType<typeof setInterval> | undefined;
const duration = (ms: number) => { const seconds = Math.max(1, Math.round(ms / 1000)); return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`; };
/** Waiting steps show elapsed time each second, so a long reference check does not look stuck. */
function syncStorageTicker() {
  const active = Object.values(storageRuns).some(Boolean);
  if (active && !storageTicker) storageTicker = setInterval(() => {
    // The page can be torn down (or rebuilt) between ticks.
    if (!document.getElementById('storage-history-progress')) { clearInterval(storageTicker); storageTicker = undefined; return; }
    for (const prefix of Object.keys(storageRuns) as StoragePrefix[]) renderStorageCounts(prefix);
  }, 1000);
  else if (!active && storageTicker) { clearInterval(storageTicker); storageTicker = undefined; }
}
function renderStorageCounts(prefix: StoragePrefix) {
  const run = storageRuns[prefix]; if (!run) return;
  const progress = run.progress, bar = el<HTMLProgressElement>(`${prefix}-progress-bar`), now = Date.now();
  const counted = progress.total > 0 && (progress.phase === 'removing' || progress.phase === 'refreshing');
  if (counted) bar.value = progress.done / progress.total * 100; else bar.removeAttribute('value');
  let text: string;
  if (counted) {
    text = `${Math.round(progress.done / progress.total * 100)}% · ${progress.done.toLocaleString()} / ${progress.total.toLocaleString()} files · ${fileSize(progress.bytes)} of ${fileSize(progress.totalBytes)} freed`;
    const first = run.samples[0], latest = run.samples.at(-1);
    if (progress.phase === 'removing' && progress.done < progress.total && first && latest) {
      const elapsed = latest.at - first.at, processed = latest.done - first.done;
      if (now - latest.at >= 8000) text += ` · no new files processed for ${duration(now - latest.at)}`;
      else if (elapsed >= 3000 && processed > 0) text += ` · about ${duration((progress.total - progress.done) * elapsed / processed)} left`;
    }
  } else text = `${progress.total ? `${progress.total.toLocaleString()} files · ${fileSize(progress.totalBytes)} · ` : ''}${duration(now - run.phaseAt)}`;
  const count = el(`${prefix}-progress-count`); if (count.textContent !== text) count.textContent = text;
}
/** Progress inside the deletion preview that started it: a step list, then a counted bar while files are removed. */
function renderStorageProgress(prefix: StoragePrefix, storage: UsageDashboardState['storage'], active: boolean) {
  const plan = prefix === 'storage-cleanup' ? storage?.plan : storage?.historyPlan;
  const progress = active && plan && storage?.status === 'cleaning' ? storage.progress ?? { phase: 'checking' as const, done: 0, total: 0, bytes: 0, totalBytes: 0 } : undefined;
  el(`${prefix}-progress`).hidden = !progress;
  if (!progress || !plan) { delete storageRuns[prefix]; syncStorageTicker(); return; }
  const steps = storageSteps[prefix], index = Math.max(0, steps.indexOf(progress.phase)), now = Date.now();
  let run = storageRuns[prefix];
  if (!run || run.token !== plan.token) run = storageRuns[prefix] = { token: plan.token, reached: 0, phase: '', phaseAt: now, samples: [], progress };
  const again = index < run.reached;
  run.reached = Math.max(run.reached, index); run.progress = progress;
  const key = `${progress.phase}:${again}`;
  if (run.phase !== key) { run.phase = key; run.phaseAt = now; }
  if (progress.phase === 'removing' && progress.done !== run.samples.at(-1)?.done) {
    if (now - (run.samples.at(-1)?.at ?? now) >= 8000) run.samples = [];
    run.samples.push({ at: now, done: progress.done });
    while (run.samples.length > 1 && run.samples[0]!.at < now - 12000) run.samples.shift();
  }
  const list = el(`${prefix}-progress-steps`);
  if (list.childElementCount !== steps.length) list.replaceChildren(...steps.map(step => { const item = node('li'); item.append(node('span', undefined, 'storage-step-mark'), node('span', storageStepLabels[step])); return item; }));
  [...list.children].forEach((item, i) => { (item as HTMLElement).dataset.state = i < run.reached ? 'done' : i === run.reached ? 'active' : 'pending'; });
  const label = again ? 'Checking references again…' : storageProgressPhases[progress.phase];
  const phase = el(`${prefix}-progress-phase`); if (phase.textContent !== label) phase.textContent = label;
  const hint = progress.phase === 'removing' ? '' : storageStepHints[progress.phase] ?? '';
  const hintNode = el(`${prefix}-progress-hint`); if (hintNode.textContent !== hint) hintNode.textContent = hint; hintNode.hidden = !hint;
  renderStorageCounts(prefix); syncStorageTicker();
}
/** Headline of a finished cleanup. */
function doneCard(bytes: number) {
  const card = node('div', undefined, 'storage-done'), icon = node('span', undefined, 'codicon codicon-pass-filled');
  icon.setAttribute('aria-hidden', 'true'); card.append(icon, node('strong', `${fileSize(bytes)} freed`)); return card;
}
const cleanKindLabels: Record<CleanupKind, string> = { checkpoints: 'Message checkpoints', undo: 'Restore backups', tracking: 'Change tracking', unused: 'Unused snapshots' };
/** Restore points (including tracking timeline points), plus the tracking baselines included. */
function historyCounts(groups: StoredHistoryRow[]) {
  const tracking = groups.filter(group => group.kind === 'tracking').length;
  return `${groups.reduce((sum, group) => sum + group.count, 0)} restore points${tracking ? ` · ${plural(tracking, 'tracking baseline')}` : ''}`;
}
const joinWords = (words: string[]) => words.length < 2 ? words[0] ?? '' : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
function cleanKindSummary(storage: UsageDashboardState['storage'], kind: CleanupKind): { detail: string; bytes?: number; available: boolean } {
  if (kind === 'unused') { const files = storage?.cleanable?.files ?? 0; return { detail: `${plural(files, 'unused file')} · older than 10 min`, bytes: storage?.cleanable?.bytes, available: files > 0 }; }
  const groups = (storage?.histories ?? []).filter(group => group.kind === kind), points = groups.reduce((sum, group) => sum + group.count, 0);
  return { detail: kind === 'checkpoints' ? `${plural(points, 'restore point')} in ${plural(groups.length, 'conversation')}` : kind === 'tracking' ? `${plural(groups.length, 'project')} · baseline and its restore points · stops change tracking` : plural(groups.length, 'backup'), bytes: storage?.histories ? groups.reduce((sum, group) => sum + group.bytes, 0) : undefined, available: groups.length > 0 };
}
function chosenCleanKinds(storage: UsageDashboardState['storage']) {
  return (Object.keys(cleanKindLabels) as CleanupKind[]).filter(kind => cleanKinds.has(kind) && cleanKindSummary(storage, kind).available);
}
function renderCleanChoices(storage: UsageDashboardState['storage']) {
  if (storage?.historyPlan?.kinds) closeCleanChoices();
  if (!cleanDialog.open) return;
  const busy = !storage || ['idle', 'loading', 'cleaning'].includes(storage.status), locked = busy || !!storage?.error || !!storage?.cleanupBlocked;
  el<HTMLButtonElement>('storage-clean-review').disabled = locked || !chosenCleanKinds(storage).length;
  const kinds = Object.keys(cleanKindLabels) as CleanupKind[], summaries = kinds.map(kind => cleanKindSummary(storage, kind));
  const signature = JSON.stringify([locked, summaries, [...cleanKinds]]);
  if (signature === cleanSignature) return;
  cleanSignature = signature;
  const list = el('storage-clean-kinds'); list.replaceChildren();
  kinds.forEach((kind, index) => {
    const summary = summaries[index]!, row = node('label', undefined, 'storage-history-row'), checkbox = node('input');
    checkbox.type = 'checkbox'; checkbox.checked = summary.available && cleanKinds.has(kind); checkbox.disabled = locked || !summary.available; checkbox.dataset.cleanKind = kind;
    checkbox.onchange = () => {
      if (checkbox.checked) cleanKinds.add(kind); else cleanKinds.delete(kind);
      renderCleanChoices(state?.storage); document.querySelector<HTMLInputElement>(`input[data-clean-kind="${kind}"]`)?.focus();
    };
    const copy = node('span', undefined, 'storage-history-copy'); copy.append(node('strong', cleanKindLabels[kind]), node('small', summary.available ? summary.detail : 'Nothing to clean'));
    const bytes = node('span', summary.bytes === undefined ? '—' : fileSize(summary.bytes), 'storage-history-size');
    if (kind !== 'unused') bytes.title = 'Referenced snapshot size; data shared with kept history or Review stays.';
    row.append(checkbox, copy, bytes); list.append(row);
  });
}
function nativeHistoryCutoff() {
  const age = Number(el<HTMLSelectElement>('native-history-age').value), date = el<HTMLInputElement>('native-history-before').value;
  return Math.min(Date.now() - age * 86400000, date ? new Date(`${date}T00:00:00`).getTime() : Infinity);
}
// A year is a local calendar year: January 1 inclusive to the next January 1 exclusive.
const yearStart = (year: number) => new Date(year, 0, 1).getTime();
function nativeHistoryFilter(): ConversationFilter {
  const provider = el<HTMLSelectElement>('native-history-provider').value, archive = el<HTMLSelectElement>('native-history-archive').value, query = el<HTMLInputElement>('native-history-search').value;
  const year = Number(el<HTMLSelectElement>('native-history-year').value) || undefined, cutoff = nativeHistoryCutoff();
  return { before: year ? Math.min(cutoff, yearStart(year + 1)) : cutoff, ...(year ? { after: yearStart(year) } : {}), ...(provider ? { provider: provider as UsageProvider } : {}), ...(archive ? { archived: archive === 'archived' } : {}), ...(query.trim() ? { query } : {}) };
}
function nativeFilterDescription() {
  const filter = nativeHistoryFilter(), age = el<HTMLSelectElement>('native-history-age').value, date = el<HTMLInputElement>('native-history-before').value;
  return ['All matching', filter.provider === 'Claude' ? 'Claude Code' : filter.provider ?? 'both agents',
    date ? `last message before ${new Date(`${date}T00:00:00`).toLocaleDateString()}` : age === '0' ? '' : `last message ${age}+ days ago`,
    el<HTMLSelectElement>('native-history-year').value ? `year ${el<HTMLSelectElement>('native-history-year').value}` : date || age !== '0' ? '' : 'any time',
    filter.archived === undefined ? '' : filter.archived ? 'archived' : 'unarchived', filter.query ? `“${filter.query.trim()}”` : ''].filter(Boolean).join(' · ');
}
let nativeYearSignature = '';
/** Years with local history, newest first; the chosen year stays listed even after its chats are deleted. */
function renderNativeYears(rows: NonNullable<UsageDashboardState['conversationCleanup']>['conversations'] & {}) {
  const select = el<HTMLSelectElement>('native-history-year'), chosen = select.value, counts = new Map<number, number>();
  for (const row of rows) { const year = new Date(conversationTime(row)).getFullYear(); counts.set(year, (counts.get(year) ?? 0) + 1); }
  if (chosen && !counts.has(Number(chosen))) counts.set(Number(chosen), 0);
  const years = [...counts].sort((a, b) => b[0] - a[0]), signature = JSON.stringify(years);
  if (signature === nativeYearSignature) return;
  nativeYearSignature = signature;
  select.replaceChildren(new Option('All years', ''), ...years.map(([year, count]) => new Option(`${year} (${count})`, String(year))));
  select.value = chosen;
}
function visibleNativeHistory(value: UsageDashboardState['conversationCleanup']) {
  const filter = nativeHistoryFilter();
  return (value?.conversations ?? []).filter(row => matchesConversation(row, filter))
    .sort((a, b) => (nativeHistoryOldestFirst ? 1 : -1) * (conversationTime(a) - conversationTime(b)) || a.key.localeCompare(b.key));
}
function renderNativeDialog(value: UsageDashboardState['conversationCleanup']) {
  if (!nativeDialog) return;
  const dialog = el('native-cleanup-dialog'), details = el('native-cleanup-details'), progress = el<HTMLProgressElement>('native-cleanup-progress');
  const finished = !nativeDeletePending && (value?.status === 'ready' || value?.status === 'error');
  if (finished) nativeDialog.finishedAt ??= Date.now();
  el('native-cleanup-scope').textContent = nativeDialog.scope;
  details.replaceChildren();
  const section = (kind: string, title: string, items: { title: string; detail?: string }[], open = false) => {
    if (!items.length) return;
    const box = node('details'), list = node('ul'); box.dataset.kind = kind; box.open = open; box.append(node('summary', `${title} (${items.length})`));
    for (const item of items) { const row = node('li'); row.append(node('span', item.title)); if (item.detail) row.append(node('small', item.detail)); list.append(row); }
    box.append(list); details.append(box);
  };
  let status = 'running', icon = 'loading account-switch-spinner', title = 'Deleting conversations', summary: string;
  if (!finished) {
    const dates = value?.dates, deleting = value?.status === 'cleaning' && !dates && value.total;
    if (!deleting) title = 'Preparing cleanup';
    summary = dates ? `Reading message dates · ${dates.done} / ${dates.total}. Matching uses the exact last message, so this finishes before anything is deleted.`
      : deleting ? `Deleting conversations · ${value.done ?? 0} / ${value.total}…` : 'Finding every conversation to delete…';
    if (dates?.total) progress.value = 100 * dates.done / dates.total; else if (deleting) progress.value = 100 * (value.done ?? 0) / value.total!; else progress.removeAttribute('value');
  } else if (value?.status === 'error') {
    status = 'error'; icon = 'error'; title = 'Cleanup failed'; summary = `${value.error ?? 'Conversation cleanup failed.'} Nothing more was deleted.`;
  } else {
    const result = value?.result, removed = result?.removed.length ?? 0, kept = result?.kept ?? [], titles = result?.titles ?? {};
    const failures = result?.failures ?? [], skipped = result?.skipped ?? [];
    status = failures.length ? 'error' : removed ? (kept.length || skipped.length ? 'warning' : 'success') : 'empty';
    icon = failures.length ? 'error' : removed ? (status === 'warning' ? 'warning' : 'check') : 'info';
    title = result?.cancelled ? 'Cleanup cancelled' : failures.length ? 'Cleanup finished with problems' : removed ? 'Cleanup complete' : 'Nothing was deleted';
    summary = [removed ? `Deleted ${plural(removed, 'conversation')} and freed ${fileSize(result!.bytes)}. Their token counts stay in the usage dashboard.` : 'No conversation could be deleted.',
      kept.length + skipped.length ? `${plural(kept.length + skipped.length, 'conversation')} kept.` : '', failures.length ? `${plural(failures.length, 'problem')} reported.` : ''].filter(Boolean).join(' ');
    if (result?.cancelled) summary = `${removed ? summary : 'Nothing was deleted.'} Remaining deletions were cancelled.`;
    section('failures', 'Problems', failures.map(failure => ({ title: failure })), true);
    section('kept', 'Kept', [...kept.map(row => ({ title: row.title, detail: row.reason })), ...skipped.map(key => ({ title: titles[key] ?? key, detail: 'Changed or became protected during cleanup.' }))], !removed || kept.length + skipped.length <= 5);
    section('removed', 'Deleted', (result?.removed ?? []).map(key => ({ title: titles[key] ?? key })));
  }
  dialog.dataset.status = status; el('native-cleanup-icon').className = `codicon codicon-${icon}`;
  el('native-cleanup-title').textContent = title; el('native-cleanup-summary').textContent = summary;
  progress.hidden = finished;
  el('native-cleanup-note').textContent = finished ? `Finished in ${Math.max(0.1, (nativeDialog.finishedAt! - nativeDialog.startedAt) / 1000).toFixed(1)}s` : 'You can hide this window while cleanup continues.';
  el('native-cleanup-close').textContent = finished ? 'Done' : 'Hide';
}
function renderNativeProgress(value: UsageDashboardState['conversationCleanup'], busy: boolean) {
  el('native-history-status').textContent = value?.status === 'cleaning' ? value.dates ? `Reading message dates · ${value.dates.done} / ${value.dates.total}…` : value.total ? `Deleting conversations · ${value.done ?? 0} / ${value.total}…` : 'Preparing cleanup…' : busy ? 'Reading local conversations…' : `${selectedNativeHistory.size} selected`;
  el('native-history-status').classList.toggle('native-sr-only', !busy);
  el('native-history-running').hidden = value?.status !== 'cleaning';
  const progress = el<HTMLProgressElement>('native-history-progress');
  if (value?.dates?.total) progress.value = 100 * value.dates.done / value.dates.total; else if (value?.total) progress.value = 100 * (value.done ?? 0) / value.total; else progress.removeAttribute('value');
  renderNativeDialog(value);
}
function renderNativeHistory(value: UsageDashboardState['conversationCleanup']) {
  const busy = value?.status === 'loading' || value?.status === 'cleaning' || nativeDeletePending, locked = busy || !!value?.plan;
  const scanned = !!value?.conversations, all = value?.conversations ?? [], rows = visibleNativeHistory(value), visible = rows.slice(0, nativeHistoryLimit);
  const selected = () => all.filter(row => selectedNativeHistory.has(row.key));
  const keys = new Set(all.filter(row => !row.blocked).map(row => row.key));
  if (scanned) for (const key of selectedNativeHistory) if (!keys.has(key)) selectedNativeHistory.delete(key);
  for (const id of ['native-history-provider', 'native-history-age', 'native-history-before', 'native-history-year', 'native-history-archive', 'native-history-search', 'native-history-sort']) el<HTMLInputElement>(id).disabled = locked;
  renderNativeYears(all);
  el<HTMLButtonElement>('native-history-select').disabled = locked || !visible.some(row => !row.blocked && !selectedNativeHistory.has(row.key));
  el<HTMLButtonElement>('native-history-clear').disabled = locked || !selectedNativeHistory.size;
  const cannotDelete = locked || value?.status !== 'ready' || !!value?.errors?.length || !!value?.error;
  el<HTMLButtonElement>('native-history-preview').disabled = cannotDelete || !selectedNativeHistory.size;
  const matching = rows.filter(row => !row.blocked).length, deleteMatching = el<HTMLButtonElement>('native-history-delete-matching');
  deleteMatching.disabled = cannotDelete || !matching;
  // Pending dates use the newer file time, so reading them can only add matches.
  deleteMatching.textContent = `Delete all matching (${matching}${value?.dates ? '+' : ''})`;
  const sort = el('native-history-sort'); sort.textContent = `Last message ${nativeHistoryOldestFirst ? '↑' : '↓'}`;
  sort.setAttribute('aria-label', `Last message, ${nativeHistoryOldestFirst ? 'oldest' : 'newest'} first. Click for ${nativeHistoryOldestFirst ? 'newest' : 'oldest'} first.`);
  el<HTMLButtonElement>('native-history-delete').disabled = busy || !value?.plan;
  el<HTMLButtonElement>('native-history-cancel').disabled = busy;
  const age = el<HTMLSelectElement>('native-history-age').value, archive = el<HTMLSelectElement>('native-history-archive').value;
  const hasCustomDate = el<HTMLInputElement>('native-history-before').value || el<HTMLSelectElement>('native-history-year').value;
  const preset = archive === 'archived' && !hasCustomDate ? 'archived'
    : age !== '0' && archive !== 'archived' ? 'old'
    : !hasCustomDate && archive === '' ? 'all' : '';
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-native-preset]')) { button.disabled = locked; button.setAttribute('aria-pressed', String(button.dataset.nativePreset === preset)); }
  el('native-history-workspace').hidden = !scanned || !!value?.plan || value?.status === 'cleaning';
  datePickers.sync();
  dropdowns.sync();
  el('native-history-selection-bar').hidden = !scanned || !!value?.plan || value?.status === 'cleaning' || !selectedNativeHistory.size;
  el('native-history-list').hidden = !!value?.plan || value?.status === 'cleaning';
  el('native-history-overview').textContent = scanned ? `${plural(all.length, 'conversation')} · ${fileSize(all.reduce((sum, row) => sum + row.bytes, 0))} stored locally` : 'Your local Codex and Claude Code chats, across all projects.';
  el('native-history-count').textContent = `${rows.length} ${rows.length === 1 ? 'match' : 'matches'}${visible.length < rows.length ? ` · first ${visible.length} shown` : ''}${rows.some(row => row.blocked) ? ` · ${rows.filter(row => row.blocked).length} protected` : ''}${value?.dates ? ` · reading message dates ${value.dates.done} / ${value.dates.total}…` : ''}`;
  el('native-history-selection').textContent = `${plural(selectedNativeHistory.size, 'conversation')} selected`;
  el('native-history-selection-size').textContent = `${fileSize(selected().reduce((sum, row) => sum + row.bytes, 0))} to remove`;
  el('native-history-roots').textContent = value ? `Codex: ${value.roots.Codex} · Claude Code: ${value.roots.Claude}` : '';
  const errors = el('native-history-errors'); errors.replaceChildren();
  const issues = [...(value?.errors ?? []), ...(value?.error ? [value.error] : [])]; errors.hidden = !issues.length;
  for (const error of issues) errors.append(node('p', error));
  const signature = JSON.stringify([visible, scanned, busy, locked, !!value?.dates, [...selectedNativeHistory]]), list = el('native-history-list');
  if (signature !== nativeListSignature) {
    nativeListSignature = signature; const scroll = list.scrollTop; list.replaceChildren();
    const rangeRows = visible.map(row => ({ key: row.key, disabled: locked || !!row.blocked }));
    if (busy && !scanned) loadingRows(list, 4);
    else if (!scanned || !rows.length) {
      const empty = node('div', undefined, 'native-empty'), icon = node('span', undefined, `codicon codicon-${!scanned ? 'history' : 'search'}`); icon.setAttribute('aria-hidden', 'true');
      empty.append(icon, node('strong', !scanned ? 'Your conversation history' : all.length ? 'No matching conversations' : 'No conversations to clean up'), node('p', !scanned ? 'Refresh to find old chats you can remove.' : all.length ? 'Try All chats, another agent or a different search.' : 'Local history will appear here after you use Codex or Claude Code.')); list.append(empty);
    } else for (const row of visible) {
      const label = node('label', undefined, 'storage-history-row native-conversation-row'), checkbox = node('input'); checkbox.type = 'checkbox'; checkbox.checked = selectedNativeHistory.has(row.key); checkbox.disabled = locked || !!row.blocked; checkbox.dataset.nativeKey = row.key;
      checkbox.setAttribute('aria-label', `Select ${row.provider} conversation: ${row.title}`);
      nativeHistoryRange.bind(checkbox, label, row.key, rangeRows, selectedNativeHistory, () => { renderNativeHistory(state?.conversationCleanup); [...list.querySelectorAll<HTMLInputElement>('input')].find(input => input.dataset.nativeKey === row.key)?.focus({ preventScroll: true }); });
      const badge = row.archived || row.blocked ? node('span', row.blocked ? 'Protected' : 'Archived', 'native-row-badge') : undefined;
      if (badge) badge.title = row.blocked ?? 'Archived in Codex';
      label.classList.toggle('native-protected', !!row.blocked);
      const last = new Date(row.lastMessageAt ?? row.updatedAt);
      const date = node('span', `${row.lastMessageAt === undefined ? '~ ' : ''}${last.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`, 'native-row-date');
      date.title = `${row.lastMessageAt === undefined ? `File update time (${value?.dates ? 'still reading message dates' : 'message timestamp unavailable'})` : 'Last message'}: ${last.toLocaleString()}`;
      label.append(checkbox, ...conversationRowContent(row.provider, row.title, row.project, badge), date, node('span', fileSize(row.bytes), 'storage-history-size')); list.append(label);
    }
    list.scrollTop = scroll;
  }
  const plan = value?.plan; el('native-history-plan').hidden = !plan;
  const conversations = el('native-history-plan-conversations'), files = el('native-history-plan-files'); conversations.replaceChildren(); files.replaceChildren();
  if (plan) {
    el('native-history-plan-summary').textContent = `${plural(plan.conversations.length, 'conversation')} · ${fileSize(plan.bytes)} to remove. Includes the subagent history listed below.`;
    for (const row of plan.conversations) { const item = node('li'); item.append(node('strong', row.title), node('small', `${row.provider === 'Claude' ? 'Claude Code' : row.provider} · ${row.project}`)); conversations.append(item); for (const file of row.files) files.append(node('li', `${file.path} · ${fileSize(file.bytes)}`)); }
  }
  if (plan?.token !== nativeHistoryPreviewToken) {
    nativeHistoryPreviewToken = plan?.token;
    if (plan) { const heading = el('native-history-plan-heading'); heading.tabIndex = -1; el('native-history-plan').scrollIntoView?.({ block: 'nearest' }); heading.focus({ preventScroll: true }); }
  }
  renderNativeProgress(value, busy);
}
/**
 * A preview scans the whole data folder and checks every snapshot, which takes seconds on a large one. Until it
 * arrives, show that it is being prepared and for how long, instead of a page that seems to ignore the click.
 */
let previewWait: { at: number; token?: string; loading: boolean } | undefined, previewWaitTicker: ReturnType<typeof setInterval> | undefined;
function waitForPreview() {
  previewWait = { at: Date.now(), token: state?.storage?.historyPlan?.token, loading: false };
  storagePage('restore'); renderPreviewWait(state?.storage);
}
function renderPreviewWait(storage: UsageDashboardState['storage']) {
  if (previewWait) {
    // An error left by an earlier preview must not end this wait: only a load that started after the click does. If the
    // host refused before loading (another storage job was running), give up after a few seconds.
    const age = Date.now() - previewWait.at;
    if (storage?.status === 'loading') previewWait.loading = true;
    else if (previewWait.loading || (storage?.historyPlan && storage.historyPlan.token !== previewWait.token) || age > 5000) previewWait = undefined;
    if (previewWait && age > 5 * 60 * 1000) previewWait = undefined;
  }
  const box = el('storage-preview-wait'), shown = box.hidden && !!previewWait; box.hidden = !previewWait;
  if (!previewWait) { if (previewWaitTicker) { clearInterval(previewWaitTicker); previewWaitTicker = undefined; } return; }
  const files = state?.extensionStorage?.files;
  el('storage-preview-wait-hint').textContent = `${files ? `Scanning ${files.toLocaleString()} files` : 'Scanning AgentTandem data'} and checking which snapshots are still in use. Nothing is deleted until you confirm.`;
  const tick = () => {
    const time = document.getElementById('storage-preview-wait-time');
    if (!previewWait || !time) { clearInterval(previewWaitTicker); previewWaitTicker = undefined; return; }
    if (!previewWait.loading && Date.now() - previewWait.at > 5000) { renderPreviewWait(state?.storage); return; }
    time.textContent = duration(Date.now() - previewWait.at);
  };
  tick(); previewWaitTicker ??= setInterval(tick, 1000);
  if (shown) box.scrollIntoView?.({ block: 'nearest' });
}
function renderStorageStatus(storage: UsageDashboardState['storage']) {
  const removing = storage?.status === 'cleaning' && storage.progress?.phase === 'removing' ? storage.progress : undefined;
  el('storage-status').textContent = removing ? `Removing selected storage data · ${removing.done} / ${removing.total} files…` : storage?.status === 'cleaning' ? 'Removing selected storage data…' : !storage || ['idle', 'loading'].includes(storage.status) ? 'Reading AgentTandem storage…' : '';
}
function renderStorage(storage: UsageDashboardState['storage']) {
  renderPreviewWait(storage);
  if (storage?.historyPlan && storage.historyPlan.token !== historyPreviewToken) storagePage('restore');
  renderCleanChoices(storage);
  renderStorageHistories(storage);
  renderStorageProgress('storage-cleanup', storage, !!storage?.plan); renderStorageProgress('storage-history', storage, !!storage?.historyPlan);
  const busy = !storage || ['idle', 'loading', 'cleaning'].includes(storage.status);
  el('storage').setAttribute('aria-busy', String(busy));
  el('storage-path').textContent = storage?.root ?? 'Available when connected to the extension';
  renderStorageStatus(storage);
  const error = storage?.error ?? storage?.cleanupBlocked;
  el('storage-error').hidden = !error; el('storage-error').textContent = error ?? '';
  const missing = storage?.missingBlobs ?? 0;
  el('storage-warning').hidden = !missing;
  el('storage-warning').textContent = missing ? `${plural(missing, 'saved snapshot file')} already missing. Some saved comparisons or restore points may be incomplete. Cleanup can continue; remaining referenced files are kept. Choose the affected restore history to remove it.` : '';
  previewCleanup.disabled = busy || !!error || !!storage?.historyPlan?.kinds || !storage?.cleanable?.files;
  el<HTMLButtonElement>('storage-clean-all').disabled = busy || !!error || !!storage?.historyPlan?.kinds || (!storage?.histories?.length && !storage?.cleanable?.files);
  const totals = el('storage-totals'); totals.replaceChildren();
  for (const [label, bytes, detail] of [['Total stored', storage?.total, 'AgentTandem extension data only'], ['Unused snapshots', storage?.cleanable?.bytes, `${storage?.cleanable?.files ?? 0} unused files · older than 10 min · saved review is kept`]] as const) {
    const item = node('div', undefined, 'usage-total'); item.append(node('span', label), node('strong', bytes === undefined ? '—' : fileSize(bytes)), node('small', detail)); totals.append(item);
  }
  if (storage?.categories) {
    const root = el('storage-categories');
    table(root, ['Data', 'Size', 'Files'], storage.categories.map(row => [row.label, fileSize(row.bytes), row.files]));
    storage.categories.forEach((category, index) => {
      if (category.label !== 'Review snapshots & tracking') return;
      const cell = root.querySelectorAll('tbody tr')[index]?.firstElementChild; if (!cell) return;
      for (const review of storage.retainedReviews ?? []) cell.append(node('p', `${review.project} · ${fileSize(review.bytes)} kept by ${plural(review.files, 'saved comparison')}${review.undo ? ` and ${plural(review.undo, 'revert Undo file')}` : ''}`));
    });
  }
  else loadingRows(el('storage-categories'), 3);
  const result = el('storage-result'); result.replaceChildren();
  if (storage?.result) {
    const r = storage.result; result.append(doneCard(r.bytes)); result.append(node('p', `Cleaned ${r.removed} files · ${fileSize(r.bytes)} freed${r.skipped ? ` · ${r.skipped} changed or newly protected files kept` : ''}.`));
    if (r.failures.length) { const list = node('ul'); for (const failure of r.failures) list.append(node('li', failure)); result.append(node('p', `${r.failures.length} files could not be removed:`), list); }
  }
}
const sinceLabel = (at: number) => {
  const minutes = Math.round((Date.now() - at) / 60000);
  return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : minutes < 24 * 60 ? `${Math.round(minutes / 60)} h ago` : new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};
/** Keep selections across dashboard updates only while the matching file sets are unchanged. */
function cliStorageControls(groups: CliStorageGroup[], profiles: Map<string, string>, busy: boolean) {
  const previous = document.querySelector<HTMLDetailsElement>('#cli-storage');
  const checked = new Set(Array.from(previous?.querySelectorAll<HTMLInputElement>('input:checked') ?? [], box => box.value));
  const panel = node('details', undefined, 'cli-storage'); panel.id = 'cli-storage'; panel.open = previous?.open ?? false;
  panel.append(node('summary', 'Manage CLI data'));
  const choices = new Map<HTMLInputElement, CliStorageGroup>();
  const select = node('button', 'Select caches', 'quiet'), clear = node('button', 'Clear selected…'), total = node('span');
  select.id = 'cli-cache-select'; clear.id = 'cli-cache-clear'; select.type = clear.type = 'button';
  total.setAttribute('role', 'status');
  const selection = () => [...choices].filter(([box]) => box.checked).map(([, row]) => row);
  const sync = () => {
    const selected = selection(), bytes = selected.reduce((n, row) => n + row.available, 0);
    const count = selected.reduce((n, row) => n + row.availableFiles, 0);
    total.textContent = count ? `${plural(count, 'file')} · ${fileSize(bytes)} selected` : 'Nothing selected';
    clear.disabled = !count || busy;
    select.textContent = count ? 'Deselect all' : 'Select caches';
    select.disabled = busy || (!count && !groups.some(row => row.key && row.kind !== 'trash'));
  };
  select.onclick = () => {
    const reset = selection().length > 0;
    for (const [box, row] of choices) box.checked = !reset && row.kind !== 'trash';
    sync();
  };
  clear.onclick = () => send('clearCliCaches', { keys: selection().map(row => row.key) });
  const tools = node('div', undefined, 'cli-storage-tools');
  tools.append(select, total, clear); panel.append(tools);
  for (const [id, title] of profiles) {
    const rows = groups.filter(row => row.profileId === id).sort((a, b) => b.available - a.available || b.bytes - a.bytes);
    const block = node('fieldset'), heading = node('legend', title);
    block.append(heading);
    for (const row of rows) {
      const line = node('label', undefined, 'cli-storage-line');
      if (row.key) {
        const box = node('input'); box.type = 'checkbox'; box.value = row.key; box.checked = checked.has(row.key);
        box.disabled = busy; box.onchange = sync; box.setAttribute('aria-label', `${title} · ${row.label}`);
        line.append(box); choices.set(box, row);
      } else {
        const lock = node('span', undefined, 'codicon codicon-lock'); lock.setAttribute('aria-hidden', 'true'); line.append(lock);
      }
      const name = node('span', row.label);
      const note = row.kind === 'trash' ? '7+ days old · permanent' : row.kind === 'installers' ? '24+ hours old' : '';
      if (note) name.append(node('small', note));
      const size = row.key ? (row.availableFiles === row.files ? fileSize(row.available) : `${fileSize(row.available)} of ${fileSize(row.bytes)}`) : `${fileSize(row.bytes)} kept`;
      line.append(name, node('span', size)); block.append(line);
    }
    panel.append(block);
  }
  if (groups.some(row => row.kind === 'trash')) panel.append(node('p', 'Deleted skills require a separate selection. Clearing them is permanent.', 'muted'));
  sync();
  return panel;
}
type PolicyTone = 'auto' | 'choice' | 'protected' | 'kept';
interface PolicyRow { key: string; title: string; text: string; bytes?: number; chip: string; tone: PolicyTone; facts: string[]; control?: HTMLLabelElement; actions: HTMLButtonElement[] }
let policySignature = '';
/** One list: what each kind of saved data is, how big it is, who decides when it goes, and its single main action. */
function renderDataPolicies(value: UsageDashboardState) {
  const categories = value.storage?.categories ?? value.extensionStorage?.categories;
  const size = (...labels: string[]) => categories ? categories.filter(row => labels.includes(row.label)).reduce((sum, row) => sum + row.bytes, 0) : undefined;
  const auto = value.autoClean, tokens = value.tokenHistory, retained = value.data?.retained, unused = value.storage?.cleanable, limit = value.storageLimit;
  // A storage job already running would turn a second click into an error, so its buttons wait for it.
  const storageBusy = value.storage?.status === 'loading' || value.storage?.status === 'cleaning';
  const cli = value.storage?.cliData ?? [], result = value.storage?.cliResult;
  const profiles = new Map(cli.map(row => [row.profileId, cliProfileLabel(row.profileId, value.managedAccounts)]));
  const cliBusy = !!(value.accountsBusy || value.accountsRefreshing || value.accountSwitchBlocked || value.clis?.cliManager?.busy || auto?.running || limit?.running);
  // "Clean now" only removes what nothing uses; say what holds the rest, so a 0 B cleanup does not look broken.
  const tracking = value.storage?.histories?.filter(group => group.kind === 'tracking') ?? [];
  const tracked = tracking.reduce((sum, group) => sum + group.reclaimable, 0);
  const signature = JSON.stringify([categories, auto, tokens, retained, unused, limit, value.extensionStorage?.total ?? value.storage?.total, storageBusy, tracking.length, tracked, !!value.storage?.historyPlan, cli, result, [...profiles], cliBusy]);
  if (signature === policySignature) return;
  policySignature = signature;
  const button = (label: string, icon: string, id: string, onclick: () => void, disabled = false) => {
    const item = node('button', undefined, 'quiet'); item.id = id; item.type = 'button'; item.disabled = disabled;
    const glyph = node('span', undefined, `codicon codicon-${icon}`); glyph.setAttribute('aria-hidden', 'true');
    item.append(glyph, document.createTextNode(label)); item.onclick = onclick; return item;
  };
  const rows: PolicyRow[] = [];
  const toggle = node('label', undefined, 'policy-toggle'), box = node('input');
  box.type = 'checkbox'; box.id = 'autoclean-toggle'; box.checked = !!auto?.enabled; box.disabled = !auto;
  box.onchange = () => send('setAutoCleanReview', { enabled: box.checked });
  toggle.append(box, document.createTextNode(' Clean automatically'));
  const total = auto?.total;
  rows.push({
    key: 'review', title: 'Review snapshots', bytes: size('Review snapshots & tracking'),
    chip: auto?.error ? 'Cleanup blocked' : auto?.enabled ? 'Cleaned automatically' : 'Automatic cleanup off', tone: auto?.error ? 'protected' : auto?.enabled ? 'auto' : 'choice',
    text: 'Copies of your files that let you review, accept and undo agent changes. Ones nothing needs any more, for example after you accept changes, are removed once they are an hour old. Change tracking keeps a full copy of each tracked project, which only Clean all removes. Pending review is kept unless you also choose to clear it. Captures less than 10 minutes old and their required file copies stay protected even with Clean all; run cleanup again after that time if they are unused.',
    facts: [
      unused ? (unused.bytes ? `${fileSize(unused.bytes)} unused right now` : 'Nothing unused right now') : 'Measuring…',
      ...(tracked ? [`${fileSize(tracked)} kept by change tracking in ${plural(tracking.length, 'project')} · Clean all frees it and stops tracking`] : []),
      total?.runs ? `${fileSize(total.bytes)} cleaned automatically so far${total.lastAt ? ` · last ${sinceLabel(total.lastAt)}` : ''}` : 'Nothing cleaned automatically yet',
      ...(auto?.error ? [`Automatic cleanup could not finish: ${auto.error}`] : []),
    ],
    control: toggle,
    actions: [button(auto?.running ? 'Cleaning…' : 'Clean now', 'sparkle', 'autoclean-now', () => send('autoCleanNow'), !auto || auto.running || storageBusy),
      button('Clean all review data…', 'trash', 'review-clean-all', () => { waitForPreview(); send('previewReviewCleanup', { scope: 'all' }); }, storageBusy || !!value.storage?.historyPlan || !size('Review snapshots & tracking'))],
  });
  const cap = limit?.bytes ?? 0, limitField = node('label', undefined, 'policy-toggle'), limitInput = node('input');
  limitInput.type = 'number'; limitInput.id = 'storage-limit'; limitInput.min = '0'; limitInput.max = '1024'; limitInput.step = '0.5'; limitInput.disabled = !limit;
  limitInput.value = String(Math.round(cap / 1024 ** 3 * 100) / 100); limitInput.setAttribute('aria-label', 'Size limit in GB, 0 turns it off');
  limitInput.onchange = () => { const gigabytes = Number(limitInput.value); if (limitInput.value !== '' && Number.isFinite(gigabytes) && gigabytes >= 0 && gigabytes <= 1024) send('setStorageLimit', { gigabytes }); };
  limitField.append(document.createTextNode('Size limit '), limitInput, document.createTextNode(' GB'));
  const limitTotal = limit?.total, used = value.extensionStorage?.total ?? value.storage?.total;
  rows.push({
    key: 'restore', title: 'Restore points', bytes: size('Message checkpoints & Undo'),
    chip: limit?.error || limit?.blocked ? 'Limit not met' : cap ? `Oldest removed above ${fileSize(cap)}` : 'You decide', tone: limit?.error || limit?.blocked ? 'protected' : cap ? 'auto' : 'choice',
    text: cap
      ? `Above ${fileSize(cap)} of AgentTandem data, cleanup removes the oldest checkpoints as needed to reach about 90% of the limit. The last restore backup is kept. Set the limit to 0 to turn it off.`
      : 'The size limit is off. Automatic cleanup keeps message checkpoints and the last restore backup.',
    facts: [
      ...(cap && used !== undefined ? [`AgentTandem data uses ${fileSize(used)} of ${fileSize(cap)}`] : []),
      ...(limitTotal?.runs ? [`${fileSize(limitTotal.bytes)} removed to stay under the limit${limitTotal.lastAt ? ` · last ${sinceLabel(limitTotal.lastAt)}` : ''}`] : []),
      ...(limit?.blocked ? ['Still above the limit: what is left is pending changes, tracking baselines, Undo, token usage, accounts or attachments, which are never removed to meet it.'] : []),
      ...(limit?.error ? [`Limit cleanup could not finish: ${limit.error}`] : []),
    ],
    control: limitField,
    actions: [button('Review restore history', 'history', 'data-restore', () => storagePage('restore'))],
  });
  const stats = tokens?.stats, packed = !!stats && stats.files > 0 && stats.compressedFiles === stats.files;
  const tokenFacts = stats ? [`${plural(stats.files, 'file')} · ${fileSize(stats.bytes)}${stats.compressedFiles ? ` · ${stats.compressedFiles} compressed` : ''}`] : ['Measuring…'];
  if (stats?.retainedFiles) tokenFacts.push(`${plural(retained?.conversations ?? stats.retainedFiles, 'conversation')} kept after the chat was deleted. This is the only copy of those counts.`);
  if (tokens?.last) tokenFacts.push(tokens.last.files ? `Compressed ${plural(tokens.last.files, 'file')}, saved ${fileSize(tokens.last.saved)}${tokens.last.failed ? ` · ${tokens.last.failed} left as they were` : ''}.` : 'Already compressed.');
  if (tokens?.error) tokenFacts.push(`Compression failed: ${tokens.error}`);
  const tokenActions = [button(tokens?.busy ? 'Compressing…' : packed ? 'Compressed' : 'Compress', 'archive', 'token-compress', () => send('compressTokenHistory'), !stats || !!tokens?.busy || packed)];
  if (retained?.conversations) tokenActions.push(button('Delete kept history…', 'trash', 'token-purge', () => send('purgeRetainedUsage'), !!tokens?.busy));
  rows.push({
    key: 'tokens', title: 'Token usage history', bytes: stats?.bytes, chip: 'Never deleted automatically', tone: 'protected',
    text: 'The saved token counts behind your Dashboard. Compressing keeps every count and only makes the files smaller; a chat that is still active may turn its file back into plain text. Deleting is permanent and always asks first.',
    facts: tokenFacts, actions: tokenActions,
  });
  if (cli.length || result || size('CLI cache & tools')) {
    const available = cli.reduce((n, row) => n + row.available, 0);
    rows.push({
      key: 'cli', title: 'CLI cache & tools', bytes: size('CLI cache & tools'), chip: 'You decide', tone: 'choice',
      text: 'Each saved account has its own CLI files. Catalogs can download again. Installed plugins, synced skills and sign-ins stay in place.',
      facts: [
        ...(cli.length ? [`${fileSize(available)} available to clear across ${plural(profiles.size, 'profile')}`] : []),
        ...(cliBusy && !storageBusy ? ['Cleanup is paused while an agent, account or storage operation is running.'] : []),
        ...(result ? [`${fileSize(result.bytes)} freed · ${plural(result.removed, 'file')} removed${result.skipped ? ` · ${result.skipped} kept because the selection changed` : ''}${result.failed ? ` · ${result.failed} could not be removed. Close the CLI and try again.` : ''}`] : []),
      ], actions: [],
    });
  }
  rows.push({ key: 'attachments', title: 'Chat attachments', bytes: size('Chat attachments'), chip: 'Always kept', tone: 'kept', text: 'Files and images you attached to chats.', facts: [], actions: [] });
  rows.push({
    key: 'other', title: 'Accounts and other data', chip: 'Always kept', tone: 'kept', text: 'Saved sign-ins, preferences and quota history. Needed for account switching and your Dashboard.', actions: [],
    facts: ['Account backups', 'Account staging'].filter(label => size(label)).map(label => `${label} · ${fileSize(size(label)!)}`),
    bytes: categories ? Math.max(0, size('Usage & account evidence', 'Preferences & other data', 'Recorded demo history', 'Account staging', 'Account backups')! - (stats?.bytes ?? 0)) : undefined,
  });
  const known = rows.reduce((sum, row) => sum + (row.bytes ?? 0), 0), list = el('data-policies');
  const cliPanel = cli.length ? cliStorageControls(cli, profiles, storageBusy || cliBusy) : undefined;
  list.replaceChildren();
  for (const row of rows) {
    const item = node('li', undefined, 'data-policy'); item.dataset.policy = row.key;
    const main = node('div', undefined, 'data-policy-main'), head = node('div', undefined, 'data-policy-title'), chip = node('span', row.chip, 'policy-chip');
    chip.dataset.tone = row.tone; head.append(node('strong', row.title), chip); main.append(head, node('p', row.text, 'muted'));
    for (const fact of row.facts) main.append(node('p', fact, 'data-policy-fact'));
    const amount = node('div', undefined, 'data-policy-size'), meter = node('i', undefined, 'data-policy-bar'), fill = node('b');
    fill.style.width = `${row.bytes && known ? Math.max(2, Math.round(row.bytes / known * 100)) : 0}%`; meter.append(fill);
    amount.append(node('strong', row.bytes === undefined ? '—' : fileSize(row.bytes)), meter);
    item.append(main, amount);
    if (row.key === 'cli' && cliPanel) item.append(cliPanel);
    if (row.control || row.actions.length) {
      const footer = node('div', undefined, 'data-policy-footer');
      if (row.control) footer.append(row.control);
      const actions = node('div', undefined, 'data-policy-actions');
      actions.append(...row.actions);
      footer.append(actions);
      item.append(footer);
    }
    list.append(item);
  }
}
let antivirusDismissed: boolean | undefined;
/** Windows only. Open until acknowledged, then collapsed but still reachable. */
function renderAntivirusTip(tip: UsageDashboardState['antivirusTip']) {
  const element = el<HTMLDetailsElement>('antivirus-tip');
  element.hidden = !tip;
  if (!tip) return;
  el('antivirus-tip-path').textContent = tip.path;
  el<HTMLButtonElement>('antivirus-dismiss').hidden = tip.dismissed;
  // Only a change of acknowledgement moves the section, so a manual toggle survives other updates.
  if (antivirusDismissed !== tip.dismissed) { element.open = !tip.dismissed; antivirusDismissed = tip.dismissed; }
}
/** Headline totals shown on every Storage tab: what agent history occupies now and what cleanup has reclaimed. */
function renderStorageOverview(value: UsageDashboardState) {
  const rows = value.conversationCleanup?.conversations, storage = value.storage?.total;
  const parts = [
    { label: 'Codex chats', color: 'var(--codex)', bytes: rows?.filter(row => row.provider === 'Codex').reduce((sum, row) => sum + row.bytes, 0) },
    { label: 'Claude Code chats', color: 'var(--claude)', bytes: rows?.filter(row => row.provider === 'Claude').reduce((sum, row) => sum + row.bytes, 0) },
    { label: 'AgentTandem data', color: 'var(--model-3)', bytes: storage },
  ], known = parts.filter(part => part.bytes !== undefined), total = known.reduce((sum, part) => sum + part.bytes!, 0);
  el('storage-in-use-total').textContent = known.length ? fileSize(total) : '—';
  const bar = el('storage-in-use-bar'), legend = el('storage-in-use-legend'); bar.replaceChildren(); legend.replaceChildren();
  for (const part of parts) {
    if (part.bytes && total) { const segment = node('span'); segment.style.flexGrow = String(part.bytes); segment.style.background = part.color; segment.title = `${part.label} · ${fileSize(part.bytes)}`; bar.append(segment); }
    const item = node('li'), swatch = node('i'); swatch.style.background = part.color;
    item.append(swatch, node('span', part.label), node('strong', part.bytes === undefined ? 'Reading…' : fileSize(part.bytes))); legend.append(item);
  }
  bar.setAttribute('aria-label', known.map(part => `${part.label} ${fileSize(part.bytes!)}`).join(', ') || 'Storage in use is still loading');
  const freed = value.storageFreed;
  el('storage-freed-total').textContent = fileSize(freed?.bytes ?? 0);
  el('storage-freed-detail').textContent = freed?.runs
    ? [freed.conversations && plural(freed.conversations, 'conversation'), freed.files && plural(freed.files, 'file'), plural(freed.runs, 'cleanup')].filter(Boolean).join(' · ')
    : 'Nothing cleaned up yet. Deleted conversations and restore history add to this total.';
  const last = el('storage-freed-last'); last.hidden = !freed?.lastAt;
  if (freed?.lastAt) last.textContent = `+${fileSize(freed.lastBytes ?? 0)} last cleanup · ${sinceLabel(freed.lastAt)}`;
  renderAntivirusTip(value.antivirusTip);
  const health = el('extension-storage-health'), usage = value.extensionStorage;
  health.hidden = !usage;
  if (usage) {
    const level = storageUsageLevel(usage); health.dataset.level = level;
    const icon = node('span', undefined, `codicon codicon-${level === 'critical' ? 'error' : level === 'warning' ? 'warning' : 'database'}`); icon.setAttribute('aria-hidden', 'true');
    const text = node('div'); text.append(node('strong', usage.total === undefined ? 'Measuring extension data…' : `AgentTandem data · ${storageSize(usage.total)}`),
      node('p', usage.error || (level === 'warning' || level === 'critical' ? `Above your ${storageSize(usage.warningBytes)} alert threshold. Open Extension data to see what uses the space and what is cleaned automatically.` : 'Snapshots, restore history, attachments and usage data stored by this extension.')));
    const manage = node('button', 'Manage extension data', 'quiet'); manage.onclick = () => { storagePage('unused'); send('storage'); };
    health.replaceChildren(icon, text, manage);
  }
}
let usageRenderSignature = '', accountsRenderSignature = '';
function render(value: UsageDashboardState) {
  const connectionProcessed = accountConnectionPending && state?.accountsBusy && !value.accountsBusy;
  if (value.conversationCleanup?.status === 'cleaning' || value.conversationCleanup?.status === 'error') nativeDeletePending = false;
  renderNativeHistory(value.conversationCleanup);
  renderStorage(value.storage);
  renderStorageOverview(value); renderDataPolicies(value);
  state = value;
  if (!initialized) { initialized = true; el<HTMLSelectElement>('filter-group').value = value.preferences.grouping; }
  el<HTMLInputElement>('show-status-quota').checked = value.preferences.showQuotaInStatusBar;
  const statusBar = statusBarPreferences(value.preferences.statusBar);
  el<HTMLSelectElement>('status-bar-providers').value = statusBar.providers;
  syncStatusBarAppCheckboxes(statusBar.providers, statusBar.apps);
  el<HTMLSelectElement>('status-bar-windows').value = statusBar.quotaWindows;
  el<HTMLSelectElement>('status-bar-alignment').value = statusBar.alignment;
  el<HTMLSelectElement>('status-bar-style').value = statusBar.style;
  for (const [key, agent] of Object.entries(statusBarColorControls)) {
    const color = statusBar[key as keyof typeof statusBarColorControls], select = el<HTMLSelectElement>(`status-bar-${agent}-color`), custom = el<HTMLInputElement>(`status-bar-${agent}-custom`);
    select.value = color.startsWith('#') ? 'custom' : color; custom.hidden = select.value !== 'custom';
    if (color.startsWith('#')) custom.value = color.toLowerCase();
  }
  document.querySelectorAll<HTMLInputElement>('[data-status-field]').forEach(input => { input.checked = statusBar.fields.includes(input.dataset.statusField as StatusBarField); });
  renderStatusBarPreview();
  el<HTMLSelectElement>('default-grouping').value = value.preferences.grouping;
  el<HTMLSelectElement>('claude-conversation-target').value = value.preferences.claudeConversationTarget ?? 'official';
  // The history scan repeats in the background; a click joins a running one, and account quota is always read again.
  el<HTMLButtonElement>('refresh').disabled = value.status === 'loading' && !value.data;
  el('dashboard').setAttribute('aria-busy', String(value.status === 'loading'));
  el('dashboard').dataset.loading = String(value.status === 'loading');
  el('dashboard-status').textContent = value.status === 'loading' ? 'Reading local CLI history…' : value.data ? `Updated ${resetClock(value.data.updatedAt)}` : 'Usage history has not been loaded.';
  el('dashboard-status').title = value.data ? `${new Date(value.data.updatedAt).toLocaleString()} · ${value.data.timezone}` : '';
  // Rebuilding the cards between press and release loses the click, so leave them alone when nothing in them changed.
  const accountsSignature = JSON.stringify([value.managedAccounts, value.accountsBusy, value.accountsRefreshing, value.accountsRenewing, value.accountsError, value.accountsNotice,
    value.accountSwitch, value.accountSwitchBlocked, value.accounts, value.quotaTicks, Math.floor(Date.now() / 60000)]);
  if (accountsSignature !== accountsRenderSignature) { accountsRenderSignature = accountsSignature; renderManagedAccounts(); }
  renderAccountSwitch(); renderAttribution();
  if (connectionProcessed) {
    accountConnectionPending = false;
    if (value.accountsError) {
      el('account-connection-error').textContent = value.accountsError; el('account-connection-error').hidden = false;
    } else accountConnection(false);
  }
  const signature = JSON.stringify([value.status, value.data && { ...value.data, recent: undefined }, value.error,
    value.accounts?.Codex?.account, value.accounts?.Claude?.account, value.managedAccounts?.map(profile => [profile.provider, profile.label, profile.status?.account || profile.identity]),
    value.conversationTitles, value.usageWindow && [value.usageWindow.from, value.usageWindow.to, value.usageWindow.days]]);
  // Account/quota updates need estimates, but leave history tables and filters intact.
  if (signature !== usageRenderSignature) { usageRenderSignature = signature; renderUsage(); }
  else renderApiActivity({ ...dateRange(), provider: el<HTMLSelectElement>('filter-provider').value as ConversationProvider || undefined,
    accountId: el<HTMLSelectElement>('filter-account').value || undefined, model: el<HTMLSelectElement>('filter-model').value || undefined,
    grouping: el<HTMLSelectElement>('filter-group').value as UsageGrouping });
  renderAccounts(); renderQuotaEstimates(); renderQuotaPace(); renderAccountGroups(usageFilters());
  const root = el('usage-coverage'), coverage = node('details', undefined, 'usage-details');
  coverage.append(node('summary', 'Data & pricing details')); root.replaceChildren(coverage);
  coverage.append(node('div', 'Local usage includes saved history across projects, archived sessions and subagents. Other devices and deleted history are excluded. Input includes cache; output includes reported reasoning.'));
  coverage.append(node('div', 'Native response and turn evidence takes priority, including account switches within one conversation. A Claude response account is never copied to other responses. Codex creator IDs do not identify the account for later turns. Claude bridge owners and a sole known Claude account can infer historical ownership. Other responses without account evidence stay under Unknown account. User-confirmed conversation or date assignments apply only where native evidence is missing and can be removed. Local quota estimates use native evidence only; Device estimates also include inferred, user-confirmed and unknown history.'));
  const pricing = node('div', `API equivalent uses published standard global token rates last updated ${PRICING_CHECKED_AT}, not historical invoices. Prompt-length premiums are estimated per response; older session-wide billing cannot be reconstructed. Fast modes, tool fees, taxes and regional premiums are excluded. Unspecified Claude cache writes use the 5-minute rate. Sources: `);
  for (const provider of ['Codex', 'Claude', 'Antigravity'] as const) { const link = node('a', provider === 'Codex' ? 'OpenAI API pricing' : provider === 'Claude' ? 'Claude API pricing' : 'Gemini API pricing'); link.href = PRICING_SOURCES[provider]; pricing.append(link, document.createTextNode(' ')); }
  coverage.append(pricing);
  if (value.data) {
    const d = value.data, skipped = d.unreadableFiles + d.malformedLines + d.oversizedLines + d.undatedRecords;
    coverage.append(node('div', `${number(d.files)} history files · ${number(d.duplicates)} repeated response records counted once${skipped ? ` · Incomplete coverage: ${d.unreadableFiles} unreadable files, ${d.malformedLines} malformed lines, ${d.oversizedLines} oversized lines, ${d.undatedRecords} undated usage records` : ''}`));
    if (d.retained) {
      const kept = node('div', `Kept after their transcripts were deleted: ${number(d.retained.tokens)} tokens from ${number(d.retained.conversations)} conversation${d.retained.conversations === 1 ? '' : 's'}. `);
      const purge = node('button', 'Delete kept token history…', 'quiet'); purge.onclick = () => send('purgeRetainedUsage'); kept.append(purge); coverage.append(kept);
    }
  }
  page(currentPage);
}
window.addEventListener('message', event => {
  if (event.data?.type === 'state') render(event.data.state);
  if (event.data?.type === 'conversationCleanupProgress') {
    const cleanup = state?.conversationCleanup, { runId, progress } = event.data;
    if (cleanup?.status === 'cleaning' && typeof runId === 'string' && cleanup.runId === runId) {
      cleanup.dates = progress.dates;
      if (progress.done !== undefined) cleanup.done = progress.done;
      if (progress.total !== undefined) cleanup.total = progress.total;
      renderNativeProgress(cleanup, true);
    }
  }
  if (event.data?.type === 'storageProgress') {
    const storage = state?.storage, { token, progress } = event.data;
    const history = storage?.historyPlan?.token === token;
    if (storage?.status === 'cleaning' && typeof token === 'string' && (history || storage.plan?.token === token)) {
      storage.progress = progress;
      renderStorageProgress(history ? 'storage-history' : 'storage-cleanup', storage, true);
      renderStorageStatus(storage);
    }
  }
  if (event.data?.type === 'dashboard') page('dashboard');
  if (event.data?.type === 'page' && ['storage', 'accounts', 'clis'].includes(event.data.page)) {
    if (event.data.page === 'storage' && ['unused', 'restore'].includes(event.data.storagePage)) currentStoragePage = event.data.storagePage;
    page(event.data.page);
  }
});
el('dashboard').setAttribute('aria-busy', 'true'); el('dashboard').dataset.loading = 'true';
el('dashboard-status').textContent = 'Reading local CLI history…'; el<HTMLButtonElement>('refresh').disabled = true;
renderAccounts(); renderUsage(); renderQuotaEstimates();
send('ready');
