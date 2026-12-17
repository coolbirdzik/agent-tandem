import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { AccountProfiles } from '../core/account-profiles';
import { claudeMetadata, nativeHome } from '../core/account-profiles';
import { claudeHistoryOwner, usageAccount } from '../core/usage-account';
import type { KnownUsageAccount } from '../core/usage-attribution-store';
import type { AccountProvider } from '../core/account-providers';
import type { UsageProvider } from '../core/usage-dashboard';
import type { ProviderAccountStatus } from './account-status';

/** Native auth/metadata is read locally to match history owners; credentials never leave this function. */
export async function knownUsageAccounts(profiles: AccountProfiles, current: Partial<Record<AccountProvider, ProviderAccountStatus>> = {}): Promise<KnownUsageAccount[]> {
  const entries = (await profiles.read()).profiles
    .filter(row => row.provider === 'Codex' || row.provider === 'Claude' || row.provider === 'Antigravity')
    .map(row => ({ provider: row.provider as UsageProvider, identity: row.identity, label: row.label as string | undefined, home: row.provider === 'Antigravity' ? '' : profiles.home(row.id) }));
  for (const provider of ['Codex', 'Claude', 'Antigravity'] as const) entries.push({ provider, identity: current[provider]?.account, label: undefined, home: provider === 'Antigravity' ? '' : nativeHome(provider) });
  const result: KnownUsageAccount[] = [];
  for (const entry of entries) {
    let claudeOwner: Record<string, unknown> | undefined;
    if (entry.provider === 'Claude') {
      try { claudeOwner = JSON.parse(await readFile(claudeMetadata(entry.home), 'utf8')).oauthAccount; } catch { /* Metadata is optional. */ }
    }
    // The SDK reports the organization name; prefer it so metadata-only identities match signed-in ones.
    const organizationName = typeof claudeOwner?.organizationName === 'string' ? claudeOwner.organizationName.trim() : '';
    const organization = organizationName || claudeOwner?.organizationUuid;
    // A signed-out or stale saved identity must not hide the identity in native metadata.
    const account = usageAccount(entry.provider, entry.identity, entry.label) ?? usageAccount(entry.provider, typeof claudeOwner?.emailAddress === 'string' ? {
      signedIn: true, method: 'Claude account', email: claudeOwner.emailAddress,
      ...(typeof organization === 'string' ? { organization } : {}),
    } : undefined);
    if (!account) continue;
    const nativeAccountIds = account.nativeAccountId ? [account.nativeAccountId] : [];
    if (entry.provider === 'Codex') {
      try {
        const auth = JSON.parse(await readFile(path.join(entry.home, 'auth.json'), 'utf8'));
        const encoded = typeof auth.tokens?.id_token === 'string' ? auth.tokens.id_token.split('.')[1] : undefined;
        const claims = encoded ? JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) : undefined;
        // A rotated or replaced auth file must not alias another saved identity.
        if (typeof claims?.email === 'string' && claims.email.trim().toLowerCase() === account.email && typeof auth.tokens?.account_id === 'string' && auth.tokens.account_id.trim()) nativeAccountIds.push(auth.tokens.account_id.trim());
      } catch { /* Native identity can still match its reported workspace ID. */ }
    } else if (entry.provider === 'Claude' && typeof claudeOwner?.emailAddress === 'string' && claudeOwner.emailAddress.trim().toLowerCase() === account.email &&
      (!account.organization || account.organization === claudeOwner.organizationUuid || (!!organizationName && account.organization === organizationName))) {
      const owner = claudeHistoryOwner(claudeOwner.accountUuid, claudeOwner.organizationUuid);
      if (owner) nativeAccountIds.push(owner);
    }
    result.push({ account, nativeAccountIds: [...new Set(nativeAccountIds)] });
  }
  return result;
}
