// Account status lookups and headings shared by usage, quota and accounts.
import kimiIcon from '../../media/kimi.svg?raw';
import { accountDisplayProfile, accountHeading } from '../core/account-display';
import { sameAccountIdentity } from '../core/account-identity';
import { type AccountProvider, isChatAccount, isKeyAccount } from '../core/account-providers';
import { canOpenClaudeLimitResets, claudeLimitResetsHint, claudeLimitResetsLabel } from '../core/claude-limit-resets';
import { UNKNOWN_ACCOUNT, usageAccount } from '../core/usage-account';
import { dashboardAccountGroups, type UsageFilters, type UsageProvider } from '../core/usage-dashboard';
import type { AccountIdentity, ProviderAccountStatus } from '../providers/account-status';
import { providerIcon } from '../ui/atoms/provider-icon';
import { createElement as node } from '../ui/foundation/dom';
import { el, send, shared } from './context';
import { usageDays } from './filters';

export function claudeResetControls(provider: string, status?: ProviderAccountStatus) {
  if (provider !== 'Claude' || !canOpenClaudeLimitResets(status?.account)) return undefined;
  const root = node('div', undefined, 'quota-reset-controls'), button = node('button', claudeLimitResetsLabel, 'quiet');
  button.dataset.claudeLimitResets = ''; button.onclick = () => send('claudeLimitResets');
  root.append(button, node('p', claudeLimitResetsHint(status?.account), 'muted'));
  return root;
}
export function codexResetControls(provider: string, status?: ProviderAccountStatus) {
  const identity = usageAccount('Codex', status?.account), current = usageAccount('Codex', shared.state?.accounts?.Codex?.account);
  if (provider !== 'Codex' || !identity || identity.id !== current?.id) return undefined;
  const count = status?.quota?.bankedResets?.availableCount, root = node('div', undefined, 'quota-reset-controls');
  const button = node('button', 'Reset usage · uses 1 reset', 'quiet'); button.dataset.resetUsage = 'Codex';
  button.disabled = !!shared.state?.accountsBusy || !!shared.state?.accountSwitchBlocked || status?.status !== 'ready' || !!status?.quotaCached || !count;
  button.title = shared.state?.accountSwitchBlocked || (count ? `${count} earned resets available. Uses one to restore eligible Codex quota.` : 'No earned resets available. Refresh quota to check.');
  button.onclick = () => { button.disabled = true; send('accountAction', { action: 'resetUsage', provider: 'Codex' }); }; root.append(button);
  const message = shared.state?.accountsError || shared.state?.accountsNotice;
  if (message) { const notice = node('p', message, shared.state?.accountsError ? 'quota-history-error' : 'muted'); notice.setAttribute('role', shared.state?.accountsError ? 'alert' : 'status'); root.append(notice); }
  return root;
}
export function renderAccountHeading(provider: AccountProvider, identity?: AccountIdentity, label?: string, status?: { text: string; state: string }, fallback?: string) {
  const display = accountHeading(provider, identity, label ?? accountDisplayProfile(provider, identity, shared.state?.managedAccounts)?.label, fallback);
  const heading = node('div', undefined, 'managed-account-heading'), icon = node('div', undefined, 'account-app-icon'); icon.append(accountAppIcon(provider));
  const copy = node('div', undefined, 'managed-account-copy'), title = node('h3', undefined, 'account-heading-title');
  title.append(node('span', display.title, 'account-heading-identity'));
  if (display.plan) title.append(node('span', display.plan, 'account-plan'));
  copy.append(title, node('span', display.description, 'muted account-heading-description')); heading.append(icon, copy);
  if (status) { const chip = node('span', status.text, 'account-state'); chip.dataset.state = status.state; heading.append(chip); }
  return heading;
}
export function currentAccountActive(provider: UsageProvider, identity?: AccountIdentity) {
  const current = provider === 'Antigravity' ? shared.state?.desktopAccounts?.Antigravity?.account : shared.state?.accounts?.[provider]?.account;
  return !!identity?.signedIn && (identity === current || sameAccountIdentity(identity, current));
}
function dashboardStatuses(): Array<{ provider: UsageProvider; status: ProviderAccountStatus; label?: string; active?: boolean }> {
  return [...(['Codex', 'Claude'] as const).flatMap(provider => shared.state?.accounts?.[provider] ? [{ provider, status: shared.state.accounts[provider]!, active: true }] : []),
    ...(shared.state?.desktopAccounts?.Antigravity ? [{ provider: 'Antigravity' as const, status: shared.state.desktopAccounts.Antigravity, active: true }] : []),
    ...(shared.state?.managedAccounts ?? []).filter(profile => isChatAccount(profile.provider) || profile.provider === 'Antigravity').map(profile => ({ provider: profile.provider as UsageProvider, label: profile.label, active: profile.active, status: profile.status ?? { status: 'loading' as const, account: profile.identity } }))];
}
export function dashboardGroups(filters: UsageFilters = { grouping: 'day' }) {
  return dashboardAccountGroups(usageDays(), filters, dashboardStatuses());
}
/** A saved Antigravity account whose app has reported nothing yet has no quota to show, so its cards would be empty. */
export const missingAntigravity = (provider: UsageProvider) => provider === 'Antigravity' && !dashboardAccountStatus(provider);
export function accountInScope(provider: UsageProvider) {
  const id = el<HTMLSelectElement>('filter-account').value;
  return !id || dashboardGroups().some(row => row.provider === provider && (row.account?.id ?? UNKNOWN_ACCOUNT) === id);
}
export function dashboardAccountStatus(provider: UsageProvider): ProviderAccountStatus | undefined {
  const id = el<HTMLSelectElement>('filter-account').value;
  const fallback = provider === 'Antigravity' ? shared.state?.desktopAccounts?.Antigravity : shared.state?.accounts?.[provider];
  if (!id) return fallback;
  const group = dashboardGroups().find(row => row.provider === provider && row.account?.id === id);
  if (!group) return undefined;
  if (group.status) return group.status;
  const account = group.account!, plan = [...(shared.state?.quotaHistory ?? [])].reverse().find(row => row.provider === provider && row.accountId === id)?.plan;
  return { status: 'ready', account: { signedIn: true, method: account.method, email: account.email, id: account.nativeAccountId, organization: account.organization, plan } };
}
export function accountAppIcon(provider: AccountProvider) {
  if (isChatAccount(provider)) return providerIcon(provider);
  if (provider === 'Claude Desktop') return providerIcon('Claude');
  const mark = node('span', provider === 'Cursor' ? '↗' : isKeyAccount(provider) ? undefined : '✦', 'account-app-mark'); if (isKeyAccount(provider)) mark.innerHTML = kimiIcon; mark.dataset.provider = provider; mark.setAttribute('aria-hidden', 'true'); return mark;
}
