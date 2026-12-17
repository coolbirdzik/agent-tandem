import type { AccountIdentity } from '../providers/account-status';
import type { UsageProvider } from './usage-dashboard';

export interface UsageAccount { id: string; provider: UsageProvider; email: string; organization?: string; nativeAccountId?: string; method: string }
export const UNKNOWN_ACCOUNT = 'unknown';
/** Claude bridge ownership is scoped to both the account and organization. */
export function claudeHistoryOwner(account: unknown, organization: unknown): string | undefined {
  return typeof account === 'string' && account.trim() && typeof organization === 'string' && organization.trim() ? JSON.stringify([account.trim(), organization.trim()]) : undefined;
}
/** Native display identity only. Anonymous API keys/backends cannot identify an account. */
export function usageAccount(provider: UsageProvider, identity?: AccountIdentity, fallbackLabel?: string): UsageAccount | undefined {
  const email = identity?.email?.trim().toLowerCase();
  const nativeAccountId = identity?.id?.trim() || undefined;
  const expectedMethod = provider === 'Codex' ? 'ChatGPT' : provider === 'Claude' ? 'Claude account' : 'Antigravity account';
  if (!identity?.signedIn) return undefined;
  if (provider === 'Antigravity') {
    if (!email && !nativeAccountId) return undefined;
    const method = identity.method || expectedMethod;
    const displayEmail = email || fallbackLabel?.trim() || `Antigravity (${nativeAccountId!.slice(0, 8)})`;
    return { id: JSON.stringify([provider, method, ...(nativeAccountId ? ['id', nativeAccountId] : [displayEmail, ''])]), provider, email: displayEmail, method,
      ...(nativeAccountId ? { nativeAccountId } : {}) };
  }
  if (!email || identity.method !== expectedMethod) return undefined;
  const organization = identity.organization?.trim() || undefined;
  return { id: JSON.stringify([provider, identity.method, ...(nativeAccountId ? ['id', nativeAccountId] : [email, organization ?? ''])]), provider, email, method: identity.method,
    ...(nativeAccountId ? { nativeAccountId } : {}), ...(organization ? { organization } : {}) };
}
export function usageAccountLabel(account?: UsageAccount): string {
  return account ? `${account.email}${account.organization ? ` · ${account.organization}` : account.nativeAccountId ? ` · ${account.nativeAccountId}` : ''}` : 'Unknown account';
}
