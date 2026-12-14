import type { AccountProfile } from './account-profiles';
import type { AccountIdentity, ProviderAccountStatus } from '../providers/account-status';
import { accountIdentityMatches, profileIdentityKey, sameAccountIdentity } from './account-identity';
import { accountProviderName, type AccountProvider } from './account-providers';

/** Display metadata only: never expose opaque native IDs or repeat the title in the description. */
export function accountHeading(provider: AccountProvider, identity?: AccountIdentity, label?: string, fallback = 'Unknown account') {
  const name = accountProviderName(provider), email = identity?.email?.trim(), customName = label?.trim(), method = identity?.method.trim();
  const genericMethod = !method || ['Claude account', 'Claude Desktop account', 'Cursor account', 'Antigravity account', 'Not signed in'].includes(method);
  const title = email || customName || (!genericMethod ? method! : fallback);
  const plan = identity?.plan?.trim().replace(/_/g, ' ') || undefined;
  const seen = new Set([title, name, plan ?? '', email ?? ''].map(value => value.toLowerCase()));
  const details = [customName, identity?.organization?.trim() || (!genericMethod ? method : undefined)].filter((value): value is string => {
    if (!value || seen.has(value.toLowerCase())) return false;
    seen.add(value.toLowerCase()); return true;
  });
  return { title, plan, description: [name, ...details].join(' · ') };
}

export function accountDisplayProfile<T extends AccountProfile & { active?: boolean; status?: ProviderAccountStatus }>(provider: AccountProvider, identity: AccountIdentity | undefined, profiles: readonly T[] = []): T | undefined {
  return [...profiles].sort((a, b) => Number(!!b.active) - Number(!!a.active))
    .find(profile => profile.provider === provider && sameAccountIdentity(profile.identity || profile.status?.account, identity));
}

/** Never attach another account's plan or quota to a saved profile label. */
export function accountProfileStatus(profile: AccountProfile & { status?: ProviderAccountStatus }, status = profile.status): ProviderAccountStatus | undefined {
  return status && !accountIdentityMatches(profile.identity, status.account)
    ? { status: 'error', account: profile.identity, error: status.account?.signedIn ? 'Account identity mismatch. Refresh or sign in again.' : 'Saved sign-in has expired or is unavailable. Sign in again.' } : status;
}

/** Saved copies of the same identity share one display row, backed by the best quota snapshot. */
export function uniqueAccountProfiles<T extends AccountProfile & { status?: ProviderAccountStatus; active?: boolean }>(profiles: readonly T[]): T[] {
  const seen = new Set<string>();
  return [...profiles].sort((a, b) => Number(!!b.active) - Number(!!a.active)
    || Number(!!b.status?.quota) - Number(!!a.status?.quota)
    || Number(!b.status?.quotaCached) - Number(!a.status?.quotaCached)
    || (b.status?.updatedAt ?? 0) - (a.status?.updatedAt ?? 0))
    .filter(row => {
      const id = profileIdentityKey(row.provider, row.identity || row.status?.account) || row.id;
      if (seen.has(id)) return false;
      seen.add(id); return true;
    });
}
