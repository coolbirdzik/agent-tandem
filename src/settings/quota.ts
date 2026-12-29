// Current quota, burn-down and tokens per 1% estimates.
import { resetSummary } from '../core/quota-status';
import { observeQuotaCycleStarts, quotaCycleScope } from '../core/quota-cycle-start';
import { findQuotaWindow, mergeQuotaObservations, observeQuotaMeters, quotaCycles, quotaEstimates, quotaMeters, quotaObservations, type QuotaTrend, quotaTrends, sameQuotaCycle } from '../core/quota-estimate';
import { quotaBurnDown, quotaPace, quotaTicks, quotaWindowDuration } from '../core/quota-pace';
import { quotaWindowText } from '../core/quota-windows';
import { usageAccount } from '../core/usage-account';
import { usageBreakdown, type UsageDay, type UsageFilters, type UsageProvider } from '../core/usage-dashboard';
import { providerIcon } from '../ui/atoms/provider-icon';
import { quotaWindowLabel } from '../ui/atoms/quota-window-label';
import { skeleton } from '../ui/atoms/skeleton';
import { createElement as node, createSvgElement as svgNode } from '../ui/foundation/dom';
import { formatCompact as compact, formatNumber as number } from '../ui/foundation/format';
import { loadingAccount, loadingRows } from '../ui/molecules/loading-placeholder';
import { quotaCycleCharts } from '../ui/organisms/quota-cycle-charts';
import { accountInScope, currentAccountActive, dashboardAccountStatus, missingAntigravity, renderAccountHeading } from './account-status';
import { dropdowns, el, shared } from './context';
import { usageDays } from './filters';
import { percent, providerLabel } from './labels';

const openQuotaHistories = new Set<string>();
export function renderAccounts() {
  const root = el('accounts'); root.replaceChildren();
  const hasAntigravity = !!shared.state?.desktopAccounts?.Antigravity || !!(shared.state?.managedAccounts ?? []).some(profile => profile.provider === 'Antigravity') || usageDays().some(row => row.provider === 'Antigravity');
  for (const provider of (hasAntigravity ? ['Codex', 'Claude', 'Antigravity'] : ['Codex', 'Claude']) as UsageProvider[]) {
    if (!accountInScope(provider) || missingAntigravity(provider)) continue;
    const status = dashboardAccountStatus(provider), account = status?.account, item = node('article');
    const active = currentAccountActive(provider, account); item.classList.add('account-card'); item.dataset.active = String(active);
    item.append(renderAccountHeading(provider, account, undefined, active ? { text: 'Active', state: 'active' } : undefined, status?.status === 'error' ? 'Account unavailable' : 'Account not loaded'));
    if ((!shared.state || status?.status === 'loading' || (shared.state.status === 'loading' && !status)) && !account && !status?.quota) {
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
function scopedQuotaObservations(provider: UsageProvider, account = dashboardAccountStatus(provider)) {
  const active = usageAccount(provider, provider === 'Antigravity' ? shared.state?.desktopAccounts?.Antigravity?.account : shared.state?.accounts?.[provider]?.account)?.id;
  return quotaObservations(provider, account, shared.state?.data, Date.now(), currentQuotaCycleStarts(provider, account)).filter(row => row.source !== 'Device' || row.accountId === active);
}
function currentQuotaCycleStarts(provider: UsageProvider, account = dashboardAccountStatus(provider)) {
  return shared.state?.quotaCycleStarts === undefined ? undefined : observeQuotaCycleStarts(shared.state.quotaCycleStarts, quotaTicks(provider, account));
}
const burnTime = (at: number, long: boolean) => new Date(at).toLocaleString(undefined, long ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
export function renderQuotaPace() {
  const root = el('quota-pace'); root.replaceChildren(); let evenPace = false, projected = false;
  for (const provider of ['Codex', 'Claude', 'Antigravity'] as const) if (accountInScope(provider)) for (const tick of quotaTicks(provider, dashboardAccountStatus(provider))) {
    const burn = quotaBurnDown(shared.state?.quotaTicks ?? [], tick), pace = quotaPace(shared.state?.quotaTicks ?? [], tick), measured = quotaWindowDuration(tick.label) !== undefined;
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
/**
 * Quota windows whose tokens-per-1% can fairly turn these days' tokens into a quota percentage: the days belong to
 * one matched account, or the trend is a Device one and no other known account used them.
 */
export function usableQuotaTrends(provider: UsageProvider, days: UsageDay[], filters: UsageFilters): QuotaTrend[] {
  const accountStatus = dashboardAccountStatus(provider), identity = usageAccount(provider, accountStatus?.account);
  const scoped = { ...filters, provider }, accounts = usageBreakdown(days, scoped).accounts;
  const matched = accounts.length === 1 && accounts[0]?.account?.id === identity?.id && !!identity;
  const otherKnownAccount = accounts.some(row => row.account && row.account.id !== identity?.id);
  const uncertain = usageBreakdown(days.filter(row => !!row.accountSource), scoped).totals.total > 0;
  return quotaTrends(provider, accountStatus, mergeQuotaObservations(shared.state?.quotaHistory ?? [], scopedQuotaObservations(provider, accountStatus)))
    .filter(trend => !!trend.tokensPerPercent && ((matched && !uncertain) || (trend.source === 'Device' && !otherKnownAccount)));
}
export function renderQuotaEstimates() {
  const root = el('quota-estimates'); root.replaceChildren();
  if (shared.state?.quotaHistoryError) root.append(node('p', shared.state.quotaHistoryError, 'quota-history-error'));
  const hasAntigravity = !!shared.state?.desktopAccounts?.Antigravity || !!(shared.state?.managedAccounts ?? []).some(profile => profile.provider === 'Antigravity') || usageDays().some(row => row.provider === 'Antigravity');
  for (const provider of (hasAntigravity ? ['Codex', 'Claude', 'Antigravity'] : ['Codex', 'Claude']) as UsageProvider[]) {
    if (!accountInScope(provider) || missingAntigravity(provider)) continue;
    const item = node('article', undefined, 'quota-estimate-provider account-card');
    const status = dashboardAccountStatus(provider), active = currentAccountActive(provider, status?.account);
    item.dataset.active = String(active);
    item.append(renderAccountHeading(provider, status?.account, undefined, active ? { text: 'Active', state: 'active' } : undefined, status?.status === 'error' ? 'Account unavailable' : 'Account not loaded'));
    const identity = usageAccount(provider, status?.account);
    const windows = node('div', undefined, 'quota-estimate-windows'); item.append(windows);
    const liveStatus = provider === 'Antigravity' ? shared.state?.desktopAccounts?.Antigravity : shared.state?.accounts?.[provider];
    if (!shared.state || (shared.state.status === 'loading' && !shared.state.data && !shared.state.quotaHistory?.length && !shared.state.quotaBaselines?.length && !quotaMeters(provider, liveStatus).length)) { const loading = node('div'); loadingRows(loading, 2); item.append(loading); root.append(item); continue; }
    const account = dashboardAccountStatus(provider), cycleStarts = currentQuotaCycleStarts(provider, account);
    const estimates = quotaEstimates(provider, account, shared.state.data, Date.now(), 'Account', cycleStarts);
    const meters = quotaMeters(provider, account, Date.now(), cycleStarts);
    const observed = observeQuotaMeters(shared.state.quotaBaselines ?? [], meters);
    // Render a valid paired sample immediately, even while the host persists it.
    const history = mergeQuotaObservations(shared.state.quotaHistory ?? [], [...scopedQuotaObservations(provider, account), ...observed.observations]);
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
