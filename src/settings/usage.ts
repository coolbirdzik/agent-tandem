// Token usage summary, chart, costs and account overview.
import { isChatAccount, isKeyAccount } from '../core/account-providers';
import { type ApiCost, emptyApiCost } from '../core/api-pricing';
import { apiActivityBreakdown } from '../core/api-token-activity';
import { compactCountdown, PROVIDER_GLYPHS } from '../core/quota-status';
import { quotaWindowText } from '../core/quota-windows';
import { UNKNOWN_ACCOUNT, usageAccount, type UsageAccount, usageAccountLabel } from '../core/usage-account';
import { emptyTotals, localDay, modelColorSlots, type TokenTotals, usageBreakdown, type UsageDashboardState, type UsageFilters, type UsageProvider } from '../core/usage-dashboard';
import type { ConversationProvider } from '../providers/conversations';
import { providerIcon } from '../ui/atoms/provider-icon';
import { quotaWindowLabel } from '../ui/atoms/quota-window-label';
import { skeleton } from '../ui/atoms/skeleton';
import { createElement as node } from '../ui/foundation/dom';
import { formatCompact as compact, formatNumber as number } from '../ui/foundation/format';
import { loadingRows } from '../ui/molecules/loading-placeholder';
import { usageMetric } from '../ui/molecules/usage-metric';
import { usageTable } from '../ui/molecules/usage-table';
import { dashboardAccountStatus, dashboardGroups, renderAccountHeading } from './account-status';
import { renderManagedAccounts } from './accounts';
import { openAttribution } from './attribution';
import { dropdowns, el, shared } from './context';
import { closeConversationDetails, renderConversations } from './conversations';
import { type AccountChoice, accountOption, accountProvider, cycleAccount, cycleUsage, cycleWindow, dateRange, localRange, renderCycleBar, renderRangeChips, renderScopeOptions, requestCycleUsage, selectedCycle, selectScope, syncScope, usageDays, usageGrouping } from './filters';
import { COST_BASIS, costLabel, duration, money, percent, providerLabel, providerName, requests } from './labels';
import { page } from './navigation';
import { usableQuotaTrends } from './quota';
import { modelBars, modelLines, modelStack, type QuotaRates, renderModelLegend, renderPeriods } from './usage-models';

let modelSignature = '';
let accountSignature = '';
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
  const rawProvider = (window ? account?.provider : filters.provider) ?? (accountId ? accountProvider(accountId) : undefined) ?? shared.state?.activeProvider ?? 'Codex';
  const provider: ConversationProvider = rawProvider === 'Antigravity' ? 'Codex' : rawProvider;
  const windows = (accountId ? dashboardAccountStatus(provider) : shared.state?.accounts?.[provider])?.quota?.windows ?? [];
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
function attributionCaption(days: NonNullable<UsageDashboardState['data']>['days'], filters: UsageFilters) {
  return ([['matched', 'Matched from quota changes'], ['inferred', 'Inferred from session evidence'], ['active', 'Active CLI sign-in'], ['manual', 'User confirmed']] as const).flatMap(([source, label]) => {
    const total = usageBreakdown(days.filter(row => row.accountSource === source), filters).totals.total;
    return total ? [`${label}: ${compact(total)} tokens`] : [];
  }).join(' · ');
}
export function renderApiActivity(filters: UsageFilters) {
  const root = el('api-activity'); root.replaceChildren();
  const account = dashboardAccountStatus('Codex');
  if (!shared.state || (filters.provider !== 'Claude' && ((!account && shared.state.status === 'loading') || (account?.status === 'loading' && !account.usage)))) {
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
    const local = usageBreakdown(shared.state.data?.days ?? [], { ...filters, provider: 'Codex', accountId: identity.id }).totals;
    if (local.requests) {
      const notice = node('div', undefined, 'api-activity-local');
      const badge = node('span', 'Local', 'source-label'); badge.dataset.source = 'Local';
      const amount = node('span', `${compact(local.total)} tokens · ${number(local.requests)} recorded requests in this selection`); amount.title = `${number(local.total)} local tokens`;
      const view = node('button', 'View local breakdown', 'quiet');
      view.onclick = () => el('totals').scrollIntoView({ behavior: document.body.classList.contains('vscode-reduce-motion') ? 'auto' : 'smooth', block: 'start' });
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
    const item = usageMetric(label, value === undefined ? '—' : format(value), value === undefined ? 'Not reported by API' : '', value === undefined ? 'Not reported by API' : number(value));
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
    usageTable(rows, ['API period', 'Tokens', 'Reported days'], result.periods.slice(-60).reverse().map(row => [row.key, row.tokens, row.days])); details.append(rows);
    if (result.periods.length > 60) details.append(node('p', 'Latest 60 periods shown.', 'muted'));
  } else root.append(node('p', 'The API reported no daily buckets for this range. Local token usage shows what this device recorded.', 'muted'));
  details.append(node('p', 'Claude: local token history, native API quota.', 'muted'));
}
export function renderAccountGroups(filters: UsageFilters) {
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
  if (!filters.provider && !filters.accountId && !filters.model) for (const profile of shared.state?.managedAccounts ?? []) {
    if (isChatAccount(profile.provider)) continue;
    if (profile.provider === 'Antigravity') {
      const account = usageAccount('Antigravity', profile.status?.account || profile.identity, profile.label);
      if (account && renderedGroups.some(group => group.provider === 'Antigravity' && group.account?.id === account.id)) continue;
    }
    const item = node('article', undefined, 'account-group'); item.dataset.kind = 'ide'; item.dataset.active = String(!!profile.active);
    item.append(renderAccountHeading(profile.provider, profile.status?.account || profile.identity, profile.label, profile.active ? { text: 'Active', state: 'active' } : undefined));
    item.append(node('span', isKeyAccount(profile.provider) ? profile.status?.quota?.credits || 'Token usage is not tracked for API keys' : 'Usage is shown in the app', 'muted account-group-meta'));
    const actions = node('div', undefined, 'actions');
    actions.append(opener(item, 'Manage account', () => { shared.accountPlatform = profile.provider; page('accounts'); renderManagedAccounts(); })); item.append(actions); root.append(item);
  }
  if (!root.children.length) root.append(node('p', shared.state?.status === 'loading' ? 'Loading accounts…' : 'No account usage in this selection.', 'empty'));
}
export function costMetric(label: string, cost: ApiCost) {
  const item = usageMetric(label, costLabel(cost), cost.unpricedTokens ? `${compact(cost.unpricedTokens)} tokens unpriced` : 'Estimate', `${cost.usd.toFixed(6)} USD for priced token usage`);
  item.dataset.cost = 'total'; item.title = COST_BASIS; return item;
}
/** Tokens and what they would cost, once per kind of token, so the two never have to be matched up across panels. */
function renderTotals(t: TokenTotals, cost: ApiCost) {
  const part = (label: string, tokens: number, usd: number, note = '') => {
    const item = usageMetric(label, tokens, [money(usd), note].filter(Boolean).join(' · ')); item.querySelector('small')!.title = `${usd.toFixed(6)} USD`; return item;
  };
  el('totals').replaceChildren(usageMetric('Total tokens', t.total, requests(t.requests)), costMetric('API equivalent', cost),
    part('Uncached input', Math.max(0, t.input - t.cacheRead - t.cacheWrite), cost.inputUsd),
    part('Cache read', t.cacheRead, cost.cacheReadUsd, t.input ? `${Math.round(t.cacheRead / t.input * 100)}% of input` : ''),
    ...(t.cacheWrite ? [part('Cache write', t.cacheWrite, cost.cacheWriteUsd)] : []),
    part('Output', t.output, cost.outputUsd, t.reasoning ? `${compact(t.reasoning)} reasoning` : ''));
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
export function renderUsage() {
  renderRangeChips();
  if (!shared.state || (shared.state.status === 'loading' && !shared.state.data)) {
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
  for (const row of shared.state.data?.days ?? []) {
    const id = row.account?.id ?? UNKNOWN_ACCOUNT;
    accounts.set(id, row.account ? choice(row.account) : { title: 'Unknown account', info: 'Unattributed history', sortLabel: 'Unknown account' });
  }
  for (const agent of ['Codex', 'Claude'] as const) {
    const account = usageAccount(agent, shared.state.accounts?.[agent]?.account);
    if (account) accounts.set(account.id, choice(account));
  }
  const agyCurrent = usageAccount('Antigravity', shared.state.desktopAccounts?.Antigravity?.account);
  if (agyCurrent) accounts.set(agyCurrent.id, choice(agyCurrent));
  for (const profile of shared.state.managedAccounts ?? []) if (isChatAccount(profile.provider) || profile.provider === 'Antigravity') {
    const account = usageAccount(profile.provider as UsageProvider, profile.status?.account || profile.identity);
    if (account) accounts.set(account.id, choice(account, profile.label));
  }
  const accountOptions = [...accounts].sort((a, b) => a[1].sortLabel.localeCompare(b[1].sortLabel));
  const usedProviders = new Set((shared.state.data?.days ?? []).map(row => row.provider)), unknownProviders = new Set((shared.state.data?.days ?? []).filter(row => !row.account).map(row => row.provider));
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
  const scopedRows = shared.state.data?.days.filter(row => (!provider || row.provider === provider) && (!accountId || (row.account?.id ?? UNKNOWN_ACCOUNT) === accountId)) ?? [];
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
  el('dashboard-error').hidden = !shared.state.error && !invalidRange;
  el('dashboard-error').textContent = invalidRange ? 'Choose an end date on or after the start date.' : shared.state.error ?? '';
  // The host replies with this cycle's usage; keep the previous view's numbers out meanwhile.
  if (cycle && !cycleData) { renderLoading(); renderAccountGroups(filters); return; }
  const result = usageBreakdown(usageDays(), filters), t = result.totals;
  renderSummary(filters, result);
  renderTotals(t, result.cost);
  shared.modelSlots = modelColorSlots(shared.state.data?.days ?? []);
  const chart = el('usage-chart'); chart.replaceChildren();
  const periods = cycleData ? cyclePeriods(result.periods, cycleData) : result.periods.slice(-30), single = !cycleData && periods.length === 1; chart.dataset.single = String(single);
  const hasAntigravityUsage = !!shared.state.desktopAccounts?.Antigravity || filters.provider === 'Antigravity' || (shared.state.data?.days ?? []).some(row => row.provider === 'Antigravity');
  const activeProviders: UsageProvider[] = hasAntigravityUsage ? ['Codex', 'Claude', 'Antigravity'] : ['Codex', 'Claude'];
  const max = Math.max(1, ...periods.map(row => row.totals.total));
  el('chart-max').textContent = compact(max); el('chart-mid').textContent = compact(max / 2);
  el('activity-title').textContent = rangeSelect.value === 'today' ? "Today's usage" : cycleData ? 'Cycle activity' : 'Token activity';
  if (!periods.length) chart.append(node('p', shared.state.status === 'loading' ? 'Reading local usage history…' : 'No recorded usage for this selection.', 'empty'));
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
  usageTable(accountRoot, ['Account', 'Total', 'Input', 'Output', 'Cache read', ...(accountCacheWrites ? ['Cache write'] : []), 'Requests', 'API USD', 'Attribution'], result.accounts.map(row => [usageAccountLabel(row.account), row.totals.total, row.totals.input, row.totals.output, row.totals.cacheRead, ...(accountCacheWrites ? [row.totals.cacheWrite] : []), row.totals.requests, costLabel(row.cost), attributionCaption(usageDays(), { ...filters, provider: row.provider, accountId: row.account?.id ?? UNKNOWN_ACCOUNT }) || (row.account ? 'Native turn evidence' : 'Unknown')]));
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
  renderPeriods(periodsDescending.slice(0, shared.periodLimit), quotaRates, window);
  if (periodsDescending.length > shared.periodLimit) {
    const more = node('button', `Show ${Math.min(60, periodsDescending.length - shared.periodLimit)} more`, 'quiet'); more.onclick = () => { shared.periodLimit += 60; renderUsage(); }; el('period-breakdown').append(more);
  }
  renderConversations(filters); renderAccountGroups(filters);
}
