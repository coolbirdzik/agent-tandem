import type { ViewState } from './types';
import type { AccountProvider } from './account-providers';
import { accountProviderName, isChatAccount, isKeyAccount } from './account-providers';
import type { ProviderAccountStatus } from '../providers/account-status';
import type { UsageDashboardState } from './usage-dashboard';
import { bankedResetCountdown, bankedResetDetails } from './banked-resets';
import { statusBarPreferences, type StatusBarPreferences } from './status-bar-preferences';
import { quotaPeriod, splitQuotaPeriods, uniqueQuotaWindows } from './quota-windows';
type QuotaState = {
  conversation?: ViewState['conversation'];
  composeProvider?: AccountProvider;
  accounts?: Partial<Record<AccountProvider, ProviderAccountStatus>>;
  managedAccounts?: UsageDashboardState['managedAccounts'];
};
/** Five cells (fits narrow laptop status bars) with eighth-block precision; reserve empty/full bars for the exact endpoints. */
function quotaProgress(remaining: number) {
  const steps = remaining <= 0 ? 0 : remaining >= 100 ? 40 : Math.max(1, Math.min(39, Math.round(remaining * 0.4)));
  const full = Math.floor(steps / 8), partial = '▏▎▍▌▋▊▉'[steps % 8 - 1] ?? '';
  return `${('█'.repeat(full) + partial).padEnd(5, '░')} ${Math.round(remaining * 10) / 10}%`;
}
/** Ring and column product icons in media/status-bar-icons-v4.ttf, one glyph per eighth of remaining quota. */
export const QUOTA_GLYPHS = { ring: 0xE010, level: 0xE020 } as const;
export const QUOTA_WINDOW_GLYPHS = { '5h': 0xE030, '7d': 0xE031, '1d': 0xE032, '30d': 0xE033 } as const;
export const PROVIDER_GLYPHS = { codex: 0xE001, claude: 0xE002, gemini: 0xE003, kimi: 0xE004 } as const;
/** Only known quota-window names become icons; provider-specific names stay readable. */
export function quotaWindowIcon(label: string) {
  const period = quotaPeriod(label);
  return period ? `$(agent-tandem-quota-window-${period})` : undefined;
}
/** Preserve model/limit context around period names, with optional escaping for native hover HTML. */
export function quotaWindowIconLabel(label: string, text: (part: string) => string = part => part) {
  return splitQuotaPeriods(label).map(part => quotaWindowIcon(part) ?? text(part)).join('');
}
/** Keep unfamiliar windows and verbose text readable; compact styles use boxed SVG-derived badges. */
function quotaWindowLabel(label: string, style: StatusBarPreferences['style']) {
  return style !== 'text' ? quotaWindowIconLabel(label) : label;
}
function quotaGlyph(kind: keyof typeof QUOTA_GLYPHS, remaining: number) {
  return `$(agent-tandem-quota-${kind}-${remaining <= 0 ? 0 : remaining >= 100 ? 8 : Math.max(1, Math.min(7, Math.round(remaining / 12.5)))})`;
}
/** Font character for a quota product icon reference, for webviews that cannot render `$(…)`. */
export function quotaGlyphCharacter(reference: string) {
  const window = /^\$\(agent-tandem-quota-window-(5h|1d|7d|30d)\)$/.exec(reference);
  if (window) return String.fromCodePoint(QUOTA_WINDOW_GLYPHS[window[1] as keyof typeof QUOTA_WINDOW_GLYPHS]);
  const match = /^\$\(agent-tandem-quota-(ring|level)-([0-8])\)$/.exec(reference);
  return match ? String.fromCodePoint(QUOTA_GLYPHS[match[1] as keyof typeof QUOTA_GLYPHS] + Number(match[2])) : undefined;
}
/** Status-bar countdown: the two largest units without spaces, e.g. 2h14m or 3d4h. */
export function compactCountdown(at: number, now = Date.now()) {
  const remaining = at - now;
  if (remaining <= 0) return 'now';
  if (remaining < 60000) return '<1m';
  const total = Math.floor(remaining / 60000), days = Math.floor(total / 1440), hours = Math.floor(total % 1440 / 60), minutes = total % 60;
  return days ? `${days}d${hours ? `${hours}h` : ''}` : hours ? `${hours}h${minutes ? `${minutes}m` : ''}` : `${minutes}m`;
}
/** Local wall-clock reset time: 14:30 today, Mon 14:30 this week, Nov 3 14:30 later. */
export function resetClock(at: number, now = Date.now()) {
  const date = new Date(at), today = date.toDateString() === new Date(now).toDateString();
  return date.toLocaleString(undefined, { ...(today ? {} : at - now < 6 * 86_400_000 ? { weekday: 'short' } : { month: 'short', day: 'numeric' }), hour: '2-digit', minute: '2-digit' });
}
/** A passed reset means the shown meter is stale until the next refresh. */
export function resetSummary(at: number, now = Date.now()) {
  return at <= now ? 'reset' : `resets in ${compactCountdown(at, now)}`;
}
/** Shared severity for a quota window so the status bar and its hover agree: exhausted (red), 25% or less left (warning), otherwise healthy. */
export function quotaUsageTone(usedPercent: number) {
  return usedPercent >= 100 ? 'exhausted' as const : usedPercent >= 75 ? 'warning' as const : 'healthy' as const;
}
export function quotaStatus(state: QuotaState, options: Partial<StatusBarPreferences> = {}) {
  const preferences = statusBarPreferences(options);
  const provider: AccountProvider = state.composeProvider ?? state.conversation?.conversation.provider ?? 'Codex';
  const status = state.accounts?.[provider] ?? state.managedAccounts?.find(row => row.provider === provider && row.active)?.status;
  const account = status?.account;
  const windows = uniqueQuotaWindows(status?.quota?.windows);
  const remaining = windows.length ? Math.min(...windows.map(window => Math.max(0, 100 - window.usedPercent))) : undefined;
  const tone = remaining !== undefined ? quotaUsageTone(100 - remaining) : status?.status === 'loading' ? 'loading' : 'unavailable';
  const visibleWindows = preferences.quotaWindows === 'main' ? windows.slice(0, 2) : windows;
  const left = (window: typeof windows[number]) => Math.max(0, Math.min(100, 100 - window.usedPercent));
  // Compact styles group each countdown with its quota window.
  const merged = preferences.style !== 'text' && preferences.fields.includes('quota') && preferences.fields.includes('reset');
  const now = Date.now();
  const reset = (window: typeof windows[number] | undefined) => {
    if (!window?.resetsAt) return '';
    return window.resetsAt <= now ? '· now' : `· in ${compactCountdown(window.resetsAt, now)}`;
  };
  const tightest = visibleWindows.reduce<typeof windows[number] | undefined>((best, window) => !best || left(window) < left(best) ? window : best, undefined);
  // Minimal: one column per window and only the tightest percentage (and its reset); hover names each window.
  let previousScope = '';
  const summary = preferences.style === 'minimal' ? tightest ? `${visibleWindows.map(window => quotaGlyph('level', left(window))).join('')} ${Math.round(left(tightest))}%${merged && reset(tightest) ? ` ${reset(tightest)}` : ''}` : ''
    : visibleWindows.map(window => {
      const remaining = left(window);
      const separator = window.label.indexOf(' · ');
      const scope = separator > 0 ? window.label.slice(0, separator) : '';
      const rawLabel = scope && scope === previousScope ? window.label.slice(separator + 3) : window.label;
      previousScope = scope;
      const label = quotaWindowLabel(rawLabel, preferences.style);
      const quota = `${label} ${preferences.style === 'progress' ? quotaProgress(remaining) : preferences.style === 'rings' ? `${quotaGlyph('ring', remaining)} ${Math.round(remaining)}%` : `${Math.round(remaining)}%`}`;
      return merged && reset(window) ? `${quota} ${reset(window)}` : quota;
    }).join(' · ');
  const resets = status?.quota?.bankedResets;
  const name = accountProviderName(provider), parts: string[] = [];
  const desktopPrefix = !isChatAccount(provider) && provider !== 'Antigravity' && provider !== 'Kimi Code' ? name : undefined;
  if (desktopPrefix) parts.push(desktopPrefix);
  for (const field of preferences.fields) {
    if (field === 'quota') {
      const fallback = isKeyAccount(provider) && !account ? 'No API key' : !isChatAccount(provider) && !isKeyAccount(provider) && provider !== 'Antigravity'
        ? (account?.signedIn ? (account.email || 'Signed in') : status?.status === 'loading' ? '…' : 'Signed out')
        : (status?.status === 'loading' ? '…' : 'Quota —');
      parts.push(summary || status?.quota?.credits || fallback);
    }
    if (field === 'reset' && !merged) parts.push(visibleWindows.filter(window => window.resetsAt).map(window => preferences.style === 'text' ? `${window.label} reset ${bankedResetCountdown(window.resetsAt!).replace(/ left$/, '')}` : `${quotaWindowLabel(window.label, preferences.style)} ${reset(window)}`).join(' · ') || 'Reset —');
    if (field === 'bankedResets' && resets?.availableCount) parts.push(preferences.style === 'text' ? `${resets.availableCount} banked reset${resets.availableCount === 1 ? '' : 's'}` : `↻ ${resets.availableCount}`);
    if (field === 'account') parts.push(account?.email || account?.method || 'Account —');
    if (field === 'plan') parts.push(account?.plan || 'Plan —');
  }
  const icon = provider === 'Codex' ? 'agent-tandem-codex' : provider === 'Claude' || provider === 'Claude Desktop' ? 'agent-tandem-claude' : provider === 'Antigravity' ? 'agent-tandem-gemini' : isKeyAccount(provider) ? 'agent-tandem-kimi' : 'symbol-event';
  const label = preferences.style === 'icons' ? '' : parts.join(' · ');
  const text = `$(${icon})${label ? ` ${label}` : ''}`;
  const details = windows.map(window => `${window.label}: ${Math.round(Math.max(0, 100 - window.usedPercent) * 10) / 10}% remaining${window.resetsAt ? ` · ${resetSummary(window.resetsAt, now)}` : ''}`).join('\n');
  return { provider, tone, icon, label, text, tooltip: [`${name}${account?.email ? ` · ${account.email}` : ''}${account?.plan ? ` · ${account.plan}` : ''}`, details || status?.quota?.detail || status?.error || (status?.quota?.credits ? undefined : 'Quota has not been reported by the selected CLI.'), status?.quotaCached && status.updatedAt ? `Cached quota · ${new Date(status.updatedAt).toLocaleString()}` : undefined, status?.quotaCached ? status.error : undefined, status?.quota?.credits, ...bankedResetDetails(resets, now, { showExpiryDate: false }), 'Open quota & quick account switch · Open usage dashboard from menu'].filter(Boolean).join('\n') };
}

export function statusBarProvidersFor(preferences: StatusBarPreferences, active: AccountProvider = 'Codex'): AccountProvider[] {
  if (preferences.providers === 'custom') return preferences.apps ?? ['Codex', 'Claude'];
  if (preferences.providers === 'both') return ['Codex', 'Claude'];
  if (preferences.providers === 'active') return [active];
  return [preferences.providers === 'claude' ? 'Claude' : 'Codex'];
}

export function quotaStatuses(state: QuotaState, preferences: StatusBarPreferences) {
  const active: AccountProvider = state.conversation?.conversation.provider ?? state.composeProvider ?? 'Codex';
  const providers = statusBarProvidersFor(preferences, active);
  return providers.map(provider => quotaStatus({ ...state, conversation: undefined, composeProvider: provider }, preferences));
}
