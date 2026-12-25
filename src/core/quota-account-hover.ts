import type { UsageDashboardState } from './usage-dashboard';
import type { AccountProvider } from './account-providers';
import { isKeyAccount } from './account-providers';
import type { ProviderAccountStatus } from '../providers/account-status';
import { profileIdentityKey } from './account-identity';
import { bankedResetCountdown } from './banked-resets';
import { canOpenClaudeLimitResets, claudeLimitResetsHint, claudeLimitResetsLabel } from './claude-limit-resets';
import { resetSummary, quotaUsageTone } from './quota-status';
import { uniqueQuotaWindows } from './quota-windows';
import { accountDisplayProfile, accountHeading, uniqueAccountProfiles, accountProfileStatus } from './account-display';
import codexIcon from '../../media/codex.svg?raw';
import claudeIcon from '../../media/claude.svg?raw';
import geminiIcon from '../../media/gemini.svg?raw';
import kimiIcon from '../../media/kimi.svg?raw';

/** The hover is raw HTML blocks, so user text is entity-encoded: no tags, no markdown links, no `$(icon)` syntax, no blank lines. */
const escape = (value: string) => value.replace(/[&<>"'$\\`*_{}\[\]()#!|]/g, char => `&#${char.charCodeAt(0)};`).replace(/[\r\n]+/g, ' ');
const colors = { foreground: 'foreground', orange: 'charts-orange', green: 'charts-green', yellow: 'editorWarning-foreground', red: 'errorForeground', muted: 'descriptionForeground' };
const quotaTone = (used: number) => ({ exhausted: 'red', warning: 'yellow', healthy: 'green' } as const)[quotaUsageTone(used)];
const remainingOf = (used: number) => Math.round(Math.max(0, 100 - used) * 10) / 10;
const block = (html: string) => `${html}\n\n`;
const row = (...cells: string[]) => `<tr height="24">${cells.join('')}</tr>`;
// The first table pins a stable content width; later tables stretch to match it.
const table = (...rows: string[]) => block(`<table width="100%">${rows.join('')}</table>`);
const headerTable = (...rows: string[]) => block(`<table width="460">${rows.join('')}</table>`);
const section = (title: string) => `<hr>\n\n<h5>${title}</h5>\n\n`;
export const quotaHoverCommands = ['agentTandem.quickAccounts', 'agentTandem.quickSwitchAccount', 'agentTandem.resetCodexUsage', 'agentTandem.openClaudeLimitResets', 'agentTandem.manageAccounts'] as const;
/** Sanitized spans cannot be sized, so the meter is an SVG with the same slim track as Accounts. */
const meterFill = { green: '#2ea043', yellow: '#d29922', red: '#e5534b' } as const;
const meter = (remaining: number, tone: keyof typeof meterFill, webview: boolean) => {
  const width = 222, height = 6, filled = Math.round(width * Math.max(0, Math.min(100, remaining)) / 100);
  const attributes = webview ? ` aria-hidden="true" viewBox="0 0 ${width} ${height}"` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"${attributes}><rect width="${width}" height="${height}" rx="3" fill="#888" fill-opacity=".28"/>${filled ? `<rect width="${Math.max(height, filled)}" height="${height}" rx="3" fill="${meterFill[tone]}"/>` : ''}</svg>`;
  if (webview) return svg;
  return `<img src="data:image/svg+xml;base64,${btoa(svg)}" width="${width}" height="${height}" align="middle" alt="">`;
};

export type QuotaAccountHoverState = Omit<Pick<UsageDashboardState, 'accounts' | 'managedAccounts' | 'accountsRefreshing' | 'accountsError' | 'accountsNotice' | 'accountSwitch' | 'accountsBusy' | 'accountSwitchBlocked'>, 'accounts'> & {
  accounts?: Partial<Record<AccountProvider, ProviderAccountStatus>>;
};

export function quotaAccountActionsBlocked(state: QuotaAccountHoverState) {
  return !!(state.accountsBusy || state.accountSwitchBlocked || state.accountSwitch?.status === 'running');
}

export function canUseBankedReset(state: QuotaAccountHoverState) {
  const status = state.accounts?.Codex;
  return !quotaAccountActionsBlocked(state) && status?.account?.signedIn === true && status.account.method === 'ChatGPT'
    && status.status === 'ready' && !status.quotaCached && (status.quota?.bankedResets?.availableCount ?? 0) > 0;
}

export function quotaAccountHoverHtml(provider: AccountProvider, state: QuotaAccountHoverState, surface: 'native' | 'webview', theme: 'light' | 'dark' = 'dark') {
  const status = state.accounts?.[provider] ?? state.managedAccounts?.find(row => row.provider === provider && row.active)?.status, account = status?.account, now = Date.now();
  const webview = surface === 'webview';
  const color = (text: string, tone: keyof typeof colors) => {
    const attributes = webview ? `data-tone="${tone}"` : `style="color:var(--vscode-${colors[tone]});"`;
    return `<span ${attributes}>${text}</span>`;
  };
  const chip = (text: string) => {
    const attributes = webview ? 'class="quota-hover-plan"' : 'style="color:var(--vscode-descriptionForeground);background-color:var(--vscode-editor-inactiveSelectionBackground);border-radius:4px;"';
    return `<span ${attributes}>&nbsp;${text}&nbsp;</span>`;
  };
  const windowLabel = (label: string) => escape(label.replace(/\b(5h|7d)\b/g, period => period === '5h' ? '5-hour' : 'weekly'));
  const resetTime = (at: number) => {
    const text = escape(resetSummary(at, now));
    return webview ? `<span class="quota-hover-reset">$(clock) <span>${text}</span></span>` : `$(clock) ${text}`;
  };
  // The Preferences hover is a non-interactive preview. Only the native tooltip
  // receives command URIs, generated from this fixed allowlist and encoded args.
  const action = (label: string, command: typeof quotaHoverCommands[number], args: unknown[] = [], button = false, title = '') => {
    const text = button ? `<span ${webview ? 'class="quota-hover-action"' : 'style="color:var(--vscode-button-foreground);background-color:var(--vscode-button-background);border-radius:4px;"'}>&nbsp;&nbsp;${label}&nbsp;&nbsp;</span>` : label;
    return webview ? `<span class="quota-hover-link">${text}</span>` : `<a href="command:${command}?${encodeURIComponent(JSON.stringify(args))}"${title ? ` title="${title}"` : ''}>${text}</a>`;
  };
  const busy = quotaAccountActionsBlocked(state);
  const blocks: string[] = [];
  // Markdown hovers strip font sizing. A sized image keeps the real provider mark legible.
  const geminiStar = (accent: string) => geminiIcon.replace('fill="#4285F4"', `fill="${accent}"`);
  const desktopBadge = (glyph: string, accent: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="${accent}" fill-opacity="0.18"/><text x="12" y="16" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" font-weight="700" fill="${accent}">${glyph}</text></svg>`;
  const svg = provider === 'Codex' ? codexIcon.replace('fill="black"', `fill="${theme === 'dark' ? 'white' : 'black'}"`)
    : provider === 'Claude' || provider === 'Claude Desktop' ? claudeIcon
      : provider === 'Antigravity' ? geminiStar(theme === 'dark' ? '#8ab4f8' : '#1a73e8')
        : isKeyAccount(provider) ? kimiIcon.replace('currentColor', theme === 'dark' ? 'white' : 'black')
          : desktopBadge('↗', theme === 'dark' ? '#e5e7eb' : '#111827');
  const providerIcon = webview ? '<span class="quota-hover-avatar"></span>'
    : `<img src="data:image/svg+xml;base64,${btoa(svg)}" width="24" height="24" align="middle" alt="">`;
  const display = accountHeading(provider, account, accountDisplayProfile(provider, account, state.managedAccounts)?.label, status?.status === 'error' ? 'Account unavailable' : 'Account not loaded');
  const signedIn = account ? account.signedIn
    ? `<span ${webview ? 'class="quota-hover-active"' : 'style="color:var(--vscode-button-background);background-color:var(--vscode-editor-inactiveSelectionBackground);border-radius:4px;"'}>&nbsp;$(pass-filled) Active&nbsp;</span>`
    : color('$(circle-slash) Signed out', 'muted') : '';
  blocks.push(headerTable(
    `<tr><td width="32" valign="middle">${providerIcon}</td><td valign="middle"><strong>${escape(display.title)}</strong>${display.plan ? ` &nbsp;${chip(escape(display.plan))}` : ''}<br>${color(escape(display.description), 'muted')}</td><td align="right" valign="top">${signedIn}</td></tr>`));
  const windows = uniqueQuotaWindows(status?.quota?.windows);
  if (windows.length) {
    const cells = windows.map(window => {
      const remaining = remainingOf(window.usedPercent), tone = quotaTone(window.usedPercent);
      return `<td width="222" valign="top"><strong>${windowLabel(window.label)}</strong> · ${color(`<strong>${remaining}%</strong>`, tone)} ${color('left', 'muted')}<br>${meter(remaining, tone, webview)}<br>${window.resetsAt ? color(resetTime(window.resetsAt), 'muted') : color('—', 'muted')}</td>`;
    });
    const rows: string[] = [];
    for (let i = 0; i < cells.length; i += 2) rows.push(row(cells[i]!, '<td width="12"></td>', cells[i + 1] ?? '<td width="222"></td>'));
    blocks.push(table(...rows));
  }
  if (!status?.quota?.windows.length) blocks.push(block(`<div>${color(escape(status?.quota?.credits || status?.quota?.detail || status?.error || 'Quota unavailable'), 'muted')}</div>`));
  if (status?.quotaCached) blocks.push(block(`<div>${color(`$(history) Cached quota${status.updatedAt ? ` · ${escape(new Date(status.updatedAt).toLocaleString())}` : ''}${status.error ? ` · ${escape(status.error)}` : ''}`, 'muted')}</div>`));
  if (provider === 'Codex' && account?.signedIn && account.method === 'ChatGPT') {
    const count = status?.quota?.bankedResets?.availableCount;
    const credits = (status?.quota?.bankedResets?.credits ?? []).slice().sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity));
    const reset = color(`$(gift) ${count === undefined ? 'Earned resets unavailable' : count === 0 ? 'No earned resets available' : `${count} earned reset${count === 1 ? '' : 's'} available`}`, 'muted');
    const resetAction = canUseBankedReset(state) ? action('Use 1 reset', 'agentTandem.resetCodexUsage', [profileIdentityKey(provider, account)], true, 'Reset usage · uses one earned banked reset') : '';
    // Keep the balance and each credit's expiry together, without repeating the soonest expiry.
    const details = count ? credits.slice(0, 5).map(credit => row(`<td colspan="2">${color(`&nbsp;&nbsp;${escape(credit.title || 'Banked reset')} · ${credit.expiresAt ? escape(bankedResetCountdown(credit.expiresAt, now)) : 'Expiry unavailable'}`, 'muted')}</td>`)) : [];
    if (count && (credits.length > 5 || credits.length < count)) details.push(row(`<td colspan="2">${color(credits.length > 5 ? `+${credits.length - 5} more earned resets` : credits.length ? 'Expiry details shown for some resets' : 'Expiry details unavailable', 'muted')}</td>`));
    blocks.push(section(color('BANKED RESETS', 'muted')), table(row(`<td>${reset}</td>`, `<td align="right">${resetAction}</td>`), ...details));
  }
  if (provider === 'Claude' && canOpenClaudeLimitResets(account)) {
    blocks.push(section(color('LIMIT RESETS', 'muted')), block(`<div>${action(`$(link-external) ${claudeLimitResetsLabel}`, 'agentTandem.openClaudeLimitResets')}<br>${color(escape(claudeLimitResetsHint(account)), 'muted')}</div>`));
  }
  const currentId = profileIdentityKey(provider, account);
  const profiles = uniqueAccountProfiles((state.managedAccounts ?? []).filter(row => row.provider === provider)
    .filter(row => !row.active && (!currentId || currentId !== profileIdentityKey(provider, row.identity || row.status?.account))))
    .sort((a, b) => a.label.localeCompare(b.label));
  if (profiles.length) {
    blocks.push(section(color('SWITCH ACCOUNT', 'muted')));
    blocks.push(table(...profiles.slice(0, 3).map(profile => {
      const saved = accountProfileStatus(profile), identity = saved?.account || profile.identity, quota = uniqueQuotaWindows(saved?.quota?.windows);
      const email = identity?.email && profile.label.trim().toLowerCase() !== identity.email.trim().toLowerCase() ? escape(identity.email) : '';
      // One line per window keeps each countdown readable.
      const quotaLines = quota.slice(0, 2).map(window => `${windowLabel(window.label)} ${color(`<strong>${remainingOf(window.usedPercent)}%</strong> left`, quotaTone(window.usedPercent))}${window.resetsAt ? color(` · ${resetTime(window.resetsAt)}`, 'muted') : ''}`);
      const detail = [email, saved?.quotaCached ? '$(history) cached' : '', saved?.error ? escape(saved.error) : ''].filter(Boolean).join(color(' · ', 'muted'));
      const lines = [...(quotaLines.length ? quotaLines : [color('Quota unavailable', 'muted')]), ...(detail ? [color(detail, 'muted')] : [])].join('<br>');
      const switchAction = busy ? color('$(lock) Unavailable', 'muted') : action('Switch', 'agentTandem.quickSwitchAccount', [profile.id], true);
      return row(`<td>$(account) <strong>${escape(profile.label)}</strong>${identity?.plan ? ` &nbsp;${chip(escape(identity.plan))}` : ''}<br>${lines}</td>`, `<td align="right">${switchAction}</td>`);
    })));
    if (profiles.length > 3) blocks.push(block(`<div>${action(`Show ${profiles.length - 3} more accounts…`, 'agentTandem.quickAccounts', [provider])}</div>`));
  }
  const notes = [
    state.accountSwitch?.status === 'running' ? `$(loading~spin) ${escape(state.accountSwitch.logs.at(-1)?.message || 'Switching account…')}` : '',
    state.accountsError ? color(`$(error) ${escape(state.accountsError)}`, 'red') : state.accountsNotice ? color(`$(check) ${escape(state.accountsNotice)}`, 'green') : '',
    state.accountsRefreshing ? color('$(loading~spin) Refreshing…', 'muted') : '',
    state.accountSwitchBlocked ? color(`$(lock) ${escape(state.accountSwitchBlocked)}`, 'muted') : '',
    state.accountsBusy && state.accountSwitch?.status !== 'running' ? color('$(loading~spin) Account operation in progress…', 'muted') : '',
  ].filter(Boolean);
  if (notes.length) blocks.push(block(`<div>${notes.join('<br>')}</div>`));
  blocks.push(`<hr>\n\n`, table(row(`<td>${action('$(search) Quick Accounts', 'agentTandem.quickAccounts', [provider])}</td>`, `<td align="right">${action('$(settings-gear) Manage accounts', 'agentTandem.manageAccounts')}</td>`)));
  return blocks.join('');
}
